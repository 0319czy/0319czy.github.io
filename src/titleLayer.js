import * as THREE from 'three';
import { board } from './data/board.js';
import { palette } from './palette.js';
import { TILT } from './camera.js';
import { getContent } from './content.js';

/**
 * Point-cloud titles with two independent morph slots (A/B).
 *
 * Each slot owns its own THREE.Points object, geometry buffers and progress
 * uniform, so switching components retracts the old title while the new one
 * writes itself in: the same overlap as the exploded parts and the panels.
 *
 * Orderly pairing: start points are taken from the component's own cloud
 * (sampled in generation order), then both starts and glyph targets are sorted
 * by x then y before pairing. Points therefore travel left-to-right without
 * crossing. A per-point delay makes the text write on with a wave, and the arc
 * height is a single uniform value instead of a random per-point bump.
 */

export const TITLE_FONT_STACK =
  '"Noto Sans CJK SC", "Source Han Sans SC", "PingFang SC", "Microsoft YaHei", sans-serif';

const CANVAS_W = 1024;
const CANVAS_H = 256;
const BASE_WORLD_HEIGHT = 7.2;
const MAX_POINTS = 3200;
const MIN_POINTS = 340;
const ALPHA_THRESHOLD = 140;
const COS_TILT = Math.cos(TILT);
const SIN_TILT = Math.sin(TILT);
const ARC_HEIGHT = 0.8;

const vertexShader = /* glsl */ `
uniform float uProgress;
uniform float uPixelRatio;
uniform float uTime;
uniform float uMotion;
uniform vec2 uFloatCentre;
uniform float uComponentIndex;

attribute vec3 aStart;
attribute vec3 aTarget;
attribute float aRand;
attribute float aDelay;

varying float vAlpha;
varying float vShade;

// Same coherent float as points.vert.glsl / src/float.js: the title starts on
// the floating component and the whole text rides the same offset.
float boardFloat(vec2 p) {
  float t = uTime * uMotion;
  float w1 = sin(dot(p, vec2(0.105, 0.042)) - t * 0.90);
  float w2 = sin(dot(p, vec2(-0.061, 0.118)) - t * 0.72 + 1.7);
  return 0.18 * w1 + 0.13 * w2;
}

void main() {
  // Same stagger idea as the exploded parts, but a shorter window: the text is
  // fully written by mid-explode, so the title never smears between the part and
  // its final resting place while the wave is still sweeping.
  float p = smoothstep(aDelay, aDelay + 0.32, uProgress);

  vec3 morphed = mix(aStart, aTarget, p);
  // One uniform arc for every point: no random pair-to-pair height.
  morphed.z += sin(p * 3.14159265) * ${ARC_HEIGHT.toFixed(2)};
  float bob = 0.8 * sin(uTime * uMotion * 0.55 + uComponentIndex * 1.9);
  morphed.z += boardFloat(uFloatCentre) + bob;

  vec4 mvPosition = modelViewMatrix * vec4(morphed, 1.0);
  gl_Position = projectionMatrix * mvPosition;
  gl_PointSize = clamp(2.55 * uPixelRatio * (150.0 / max(45.0, -mvPosition.z)), 1.4, 5.6 * uPixelRatio);

  vAlpha = smoothstep(0.0, 0.28, uProgress) * (0.58 + 0.42 * p);
  vShade = 0.82 + 0.18 * aRand;
}
`;

const fragmentShader = /* glsl */ `
uniform vec3 uColor;

varying float vAlpha;
varying float vShade;

void main() {
  vec2 sprite = gl_PointCoord - 0.5;
  float radius = length(sprite);
  float halo = 1.0 - smoothstep(0.18, 0.5, radius);
  float core = 1.0 - smoothstep(0.0, 0.2, radius);
  float mask = clamp(halo * 0.6 + core * 0.7, 0.0, 1.0);
  if (mask < 0.02) discard;

  gl_FragColor = vec4(uColor * (1.12 * vShade), mask * vAlpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

function createRng(seed) {
  let value = (seed * 2654435761 + 0x9e3779b9) >>> 0;
  return () => {
    value = (value * 1664525 + 1013904223) >>> 0;
    return value / 4294967296;
  };
}

/**
 * Glyph height in board units. Portrait phones see much fewer pixels per board
 * unit, so the title grows there to stay readable; wide screens keep the
 * original size. The value is fixed for the session (titles are cached).
 */
function titleWorldHeight() {
  const aspect = window.innerWidth / Math.max(1, window.innerHeight);
  const scale = THREE.MathUtils.clamp(Math.sqrt(1.6 / Math.max(0.3, aspect)), 1, 1.9);
  return BASE_WORLD_HEIGHT * scale;
}

/** Rasterise the title and return centred glyph offsets in board units. */
function sampleTitle(title, worldHeight) {
  const canvas = document.createElement('canvas');
  canvas.width = CANVAS_W;
  canvas.height = CANVAS_H;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;

  let fontSize = 150;
  ctx.font = `700 ${fontSize}px ${TITLE_FONT_STACK}`;
  const measured = ctx.measureText(title).width;
  const maxWidth = CANVAS_W * 0.92;
  if (measured > maxWidth) {
    fontSize = Math.max(42, Math.floor((fontSize * maxWidth) / measured));
  }

  ctx.clearRect(0, 0, CANVAS_W, CANVAS_H);
  ctx.font = `700 ${fontSize}px ${TITLE_FONT_STACK}`;
  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(title, CANVAS_W / 2, CANVAS_H / 2 + fontSize * 0.03);

  const pixels = ctx.getImageData(0, 0, CANVAS_W, CANVAS_H).data;

  const collect = (step) => {
    const found = [];
    const offset = step / 2;
    for (let y = offset; y < CANVAS_H; y += step) {
      for (let x = offset; x < CANVAS_W; x += step) {
        const alpha = pixels[(Math.floor(y) * CANVAS_W + Math.floor(x)) * 4 + 3];
        if (alpha > ALPHA_THRESHOLD) found.push(x, y);
      }
    }
    return found;
  };

  let step = 4;
  let samples = collect(step);
  while (samples.length / 2 > MAX_POINTS && step < 10) {
    step += 1;
    samples = collect(step);
  }
  while (samples.length / 2 < MIN_POINTS && step > 2) {
    step -= 1;
    samples = collect(step);
  }
  if (samples.length === 0) return null;

  const scale = worldHeight / CANVAS_H;
  const count = Math.min(MAX_POINTS, samples.length / 2);
  const stride = samples.length / 2 / count;
  const targets = new Float32Array(count * 2);
  for (let i = 0; i < count; i += 1) {
    const source = Math.floor(i * stride) * 2;
    targets[i * 2] = (samples[source] - CANVAS_W / 2) * scale;
    targets[i * 2 + 1] = -(samples[source + 1] - CANVAS_H / 2) * scale;
  }
  return { targets, count };
}

function titleAnchor(component, worldHeight) {
  const [cx, cy] = component.position;
  const [, sy] = component.size;
  const halfHeight = worldHeight / 2;
  const gap = 3.2;
  // Always above the part in screen space; edge components are reached by
  // flying the camera there, which keeps the title inside the viewport too.
  const anchorY = cy + sy / 2 + gap + halfHeight;
  return {
    x: cx,
    y: anchorY,
    z: board.surface + component.height + 4.5,
  };
}

/** Indices sorted by x then y; used to pair starts and glyph targets. */
function sortedIndices(values, count) {
  const order = [];
  for (let i = 0; i < count; i += 1) order.push(i);
  order.sort((a, b) => {
    const ax = values[a * 2];
    const bx = values[b * 2];
    if (ax !== bx) return ax - bx;
    return values[a * 2 + 1] - values[b * 2 + 1];
  });
  return order;
}

export function createTitleLayer(scene, pixelRatio, pointData) {
  const worldHeight = titleWorldHeight();

  function createSlot() {
    const material = new THREE.ShaderMaterial({
      uniforms: {
        uProgress: { value: 0 },
        uPixelRatio: { value: pixelRatio },
        uTime: { value: 0 },
        uMotion: { value: 1 },
        uFloatCentre: { value: new THREE.Vector2() },
        uComponentIndex: { value: 0 },
        uColor: { value: new THREE.Color(palette.pin) },
      },
      vertexShader,
      fragmentShader,
      transparent: true,
      depthWrite: false,
      depthTest: false,
      blending: THREE.AdditiveBlending,
    });

    const starts = new Float32Array(MAX_POINTS * 3);
    const targets = new Float32Array(MAX_POINTS * 3);
    const randoms = new Float32Array(MAX_POINTS);
    const delays = new Float32Array(MAX_POINTS);

    const geometry = new THREE.BufferGeometry();
    const targetAttribute = new THREE.BufferAttribute(targets, 3);
    geometry.setAttribute('position', targetAttribute);
    geometry.setAttribute('aStart', new THREE.BufferAttribute(starts, 3));
    geometry.setAttribute('aTarget', targetAttribute);
    geometry.setAttribute('aRand', new THREE.BufferAttribute(randoms, 1));
    geometry.setAttribute('aDelay', new THREE.BufferAttribute(delays, 1));
    geometry.setDrawRange(0, 0);

    const points = new THREE.Points(geometry, material);
    points.frustumCulled = false;
    points.renderOrder = 6;
    points.visible = false;
    scene.add(points);

    return {
      material,
      geometry,
      points,
      starts,
      targets,
      randoms,
      delays,
      index: -1,
    };
  }

  const slots = [createSlot(), createSlot()];
  const cache = new Map();
  let warmStarted = false;

  function build(index, component, title) {
    const sampled = sampleTitle(title, worldHeight);
    if (!sampled) return null;

    const anchor = titleAnchor(component, worldHeight);
    const rng = createRng(index + 11);
    const count = sampled.count;
    const entry = {
      count,
      starts: new Float32Array(count * 3),
      targets: new Float32Array(count * 3),
      randoms: new Float32Array(count),
      delays: new Float32Array(count),
    };

    // Own cloud points for this component, sampled in generation order.
    const startX = new Float32Array(count);
    const startY = new Float32Array(count);
    const startZ = new Float32Array(count);
    const own = [];
    for (let i = 0; i < pointData.count; i += 1) {
      if (Math.abs(pointData.components[i] - index) < 0.5) {
        own.push(
          pointData.positions[i * 3],
          pointData.positions[i * 3 + 1],
          pointData.positions[i * 3 + 2],
        );
      }
    }
    const ownCount = own.length / 3;
    for (let i = 0; i < count; i += 1) {
      const source = ownCount > 0 ? Math.floor((i * ownCount) / count) : 0;
      startX[i] = ownCount > 0 ? own[source * 3] : component.position[0];
      startY[i] = ownCount > 0 ? own[source * 3 + 1] : component.position[1];
      startZ[i] = ownCount > 0 ? own[source * 3 + 2] : board.surface + component.height;
    }

    // Sort starts (own points) and targets (glyph offsets) by the same key:
    // x first, then y. Pairs then never cross over each other.
    const startValues = new Float32Array(count * 2);
    for (let i = 0; i < count; i += 1) {
      startValues[i * 2] = startX[i];
      startValues[i * 2 + 1] = startY[i];
    }
    const startOrder = sortedIndices(startValues, count);
    const targetOrder = sortedIndices(sampled.targets, count);

    for (let i = 0; i < count; i += 1) {
      const source = startOrder[i];
      entry.starts[i * 3] = startX[source];
      entry.starts[i * 3 + 1] = startY[source];
      entry.starts[i * 3 + 2] = startZ[source];

      const targetIndex = targetOrder[i];
      const offsetX = sampled.targets[targetIndex * 2];
      const offsetY = sampled.targets[targetIndex * 2 + 1];
      entry.targets[i * 3] = anchor.x + offsetX;
      entry.targets[i * 3 + 1] = anchor.y + offsetY * COS_TILT;
      entry.targets[i * 3 + 2] = anchor.z + offsetY * SIN_TILT;

      entry.randoms[i] = rng();
      // Write-on stagger: leftmost glyphs first, in [0, 0.18].
      entry.delays[i] = count > 1 ? (0.18 * i) / (count - 1) : 0;
    }
    cache.set(index, entry);
    return entry;
  }

  function upload(slot, entry) {
    slot.starts.set(entry.starts);
    slot.targets.set(entry.targets);
    slot.randoms.set(entry.randoms);
    slot.delays.set(entry.delays);
    slot.geometry.attributes.aStart.needsUpdate = true;
    slot.geometry.attributes.aTarget.needsUpdate = true;
    slot.geometry.attributes.aRand.needsUpdate = true;
    slot.geometry.attributes.aDelay.needsUpdate = true;
    slot.geometry.setDrawRange(0, entry.count);
    slot.points.visible = true;
  }

  function warm() {
    if (warmStarted) return;
    warmStarted = true;
    let index = 0;
    const buildNext = () => {
      if (index >= board.components.length) return;
      const component = board.components[index];
      const current = index;
      index += 1;
      if (!cache.has(current)) build(current, component, getContent(component.id).title);
      if (index < board.components.length) {
        // One title per short slice: rasterising + sorting finishes long before
        // the intro ends, so the first hover cannot drop a frame.
        window.setTimeout(buildNext, 24);
      }
    };
    window.setTimeout(buildNext, 0);
  }

  /**
   * Compile the title shader once during startup with a transparent sample, so
   * the first real hover does not pay the shader-compile cost.
   */
  function prewarm(renderer, scene, camera) {
    const slot = slots[1];
    if (slot.index >= 0) return;
    const component = board.components[0];
    const entry = cache.get(0) || build(0, component, getContent(component.id).title);
    if (!entry) return;
    upload(slot, entry);
    slot.material.uniforms.uProgress.value = 0;
    slot.points.visible = true;
    // One transparent real draw is the reliable prewarm: it uploads the buffers
    // and compiles the shader before the first user hover.
    if (renderer && scene && camera) renderer.render(scene, camera);
    slot.points.visible = false;
    slot.geometry.setDrawRange(0, 0);
    slot.index = -1;
  }

  return {
    material: slots[0].material,
    warm,
    prewarm,
    /** Show one component title in a slot; index -1 hides that slot. */
    setSlot(slotIndex, index, component, title) {
      const slot = slots[slotIndex];
      if (slot.index === index) return;
      slot.index = index;
      if (index < 0) {
        slot.points.visible = false;
        slot.geometry.setDrawRange(0, 0);
        return;
      }
      slot.material.uniforms.uComponentIndex.value = index;
      slot.material.uniforms.uFloatCentre.value.set(component.position[0], component.position[1]);
      const entry = cache.get(index) || build(index, component, title);
      if (entry) upload(slot, entry);
      else slot.points.visible = false;
    },
    setProgress(slotIndex, progress) {
      slots[slotIndex].material.uniforms.uProgress.value = progress;
    },
    setPixelRatio(next) {
      for (let i = 0; i < slots.length; i += 1) {
        slots[i].material.uniforms.uPixelRatio.value = next;
      }
    },
    setTime(time, motion) {
      for (let i = 0; i < slots.length; i += 1) {
        slots[i].material.uniforms.uTime.value = time;
        slots[i].material.uniforms.uMotion.value = motion;
      }
    },
    hideSlot(slotIndex) {
      const slot = slots[slotIndex];
      slot.points.visible = false;
      slot.geometry.setDrawRange(0, 0);
      slot.index = -1;
    },
    hide() {
      for (let i = 0; i < slots.length; i += 1) {
        const slot = slots[i];
        slot.points.visible = false;
        slot.geometry.setDrawRange(0, 0);
        slot.index = -1;
      }
    },
  };
}
