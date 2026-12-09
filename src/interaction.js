import * as THREE from 'three';
import { board, componentIndex } from './data/board.js';
import { getContent } from './content.js';
import { COS_TILT, panCamera, setCameraFocus, setCameraZoom } from './camera.js';
import { boardFloat, componentFloat } from './float.js';

/**
 * Pointer / touch / keyboard state machine for the board.
 *
 * Hover hysteresis:
 *   - entering a component needs the raycast board point within ENTER_PAD units
 *   - leaving it needs the point to be further than EXIT_PAD units away
 *   The gap is wider than the pad so edges do not flicker between hover states.
 *   A short close delay lets the pointer cross the gutter into the detail panel
 *   before the hover is dropped; the panel keeps it alive while hovered.
 *
 * Two visual hover slots (A/B):
 *   Hovering a component puts it in a free slot and springs that slot's progress
 *   to 1. Moving to another component springs the old slot back to 0 and the new
 *   one to 1 at the same time, so the old part retracts while the new expands.
 *   The title layer and the panel follow the same two slots.
 *
 * Smooth motion:
 *   - uMouse is a damped copy (~80 ms) of the raw raycast point; converge uses it.
 *   - uMouseStrength and uExplodeA/B use analytic critically damped springs
 *     (position + velocity), with 450 ms in / 380 ms out for explode and 260 ms
 *     for converge. Velocity is continuous at start, end and reversal.
 *   - prefers-reduced-motion snaps every progress value to its target.
 */

const ENTER_PAD = 2.2;
const EXIT_PAD = 5.4;
const CLOSE_DELAY = 0.22;
const MOUSE_SMOOTH_TAU = 0.08;
const EDGE_ZONE = 0.08;
const EDGE_SPEED = 62;
const GUIDE_ZOOM = 2.05;
const SNAP_EPSILON = 0.001;
const SNAP_VELOCITY = 0.008;

/** Settling time (99%) of a critically damped spring with this omega. */
function omegaFor(seconds) {
  return 6.6 / seconds;
}
const OMEGA_EXPLODE_IN = omegaFor(0.45);
const OMEGA_EXPLODE_OUT = omegaFor(0.38);
const OMEGA_CONVERGE = omegaFor(0.26);
const ACTIVATION_ATTACK = 0.08;
const ACTIVATION_DECAY = 0.6;
const MCU_BREATH_PERIOD = 1.2;
const TAU = Math.PI * 2;

/** Same seed/speed/phase derivation as the trace belt in points.frag.glsl. */
function traceTiming(trace, index) {
  let length = 0;
  for (let i = 0; i < trace.points.length - 1; i += 1) {
    length += Math.hypot(
      trace.points[i + 1][0] - trace.points[i][0],
      trace.points[i + 1][1] - trace.points[i][1],
    );
  }
  const seed = (index * 0.61803398875 + 0.11) % 1;
  return {
    length,
    speed: 0.55 + ((seed * 5.31) % 1) * 0.35,
    phase: (seed * 3.17 + 0.15) % 1,
    target: componentIndex[trace.to],
    previous: 0,
  };
}

function fract(value) {
  return value - Math.floor(value);
}

/** One analytic critically damped spring step: no overshoot, no velocity jump. */
function springStep(state, target, omega, dt) {
  const x = state.value - target;
  const v = state.velocity;
  const decay = Math.exp(-omega * dt);
  const c2 = v + omega * x;
  state.value = target + (x + c2 * dt) * decay;
  state.velocity = (v - omega * c2 * dt) * decay;
}

function makeSlot() {
  return {
    index: -1,
    target: 0,
    value: 0,
    velocity: 0,
    centroidX: 0,
    centroidY: 0,
  };
}

const _debugPoint = new THREE.Vector3();

export function createInteraction({ renderer, camera, cameraState, uniforms, overlay, title, getReducedMotion }) {
  const canvas = renderer.domElement;
  const raycaster = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  const boardPlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
  const hitPoint = new THREE.Vector3();

  const slots = [makeSlot(), makeSlot()];
  const slotUniforms = [
    {
      hover: uniforms.uHoverA,
      explode: uniforms.uExplodeA,
      centroid: uniforms.uHoverCentroidA,
    },
    {
      hover: uniforms.uHoverB,
      explode: uniforms.uExplodeB,
      centroid: uniforms.uHoverCentroidB,
    },
  ];
  const mouseStrength = { value: 0, velocity: 0, target: 0 };

  // Trace-light arrival pulses. One level per component; the pulse attacks in
  // 80 ms and decays over 600 ms, and a new arrival restarts the attack without
  // summing, so two traces feeding one part still cap at 1.
  const ACTIVATION_COUNT = board.components.length;
  const traceTimings = board.traces.map((trace, index) => traceTiming(trace, index));
  const activationLevels = new Float32Array(ACTIVATION_COUNT);
  const activationAttack = new Float32Array(ACTIVATION_COUNT);
  let activationPhaseReady = false;
  let activationOverride = false;

  let activeIndex = -1;
  let activeSlot = 0;
  let activeMode = null; // 'hover' | 'locked' | null
  let pointerX = 0;
  let pointerY = 0;
  let pointerInside = false;
  let pointerKind = 'mouse';
  let overBoard = false;
  let overComponent = false;
  let closeTimer = 0;
  let dismissed = false;
  let resumeOpen = false;
  let edgeVelocityX = 0;
  let edgeVelocityY = 0;
  let edgeCooldown = 0;

  // Raw raycast point vs. the damped value the shader consumes.
  let rawMouseX = 0;
  let rawMouseY = 0;
  let smoothMouseX = 0;
  let smoothMouseY = 0;

  const touching = new Map();
  let drag = null;
  let pinch = null;
  const coarseQuery = window.matchMedia('(pointer: coarse)');
  let coarsePointer = coarseQuery.matches;

  function reducedMotion() {
    return Boolean(getReducedMotion && getReducedMotion());
  }

  function raycastAt(clientX, clientY) {
    const width = Math.max(1, window.innerWidth);
    const height = Math.max(1, window.innerHeight);
    ndc.set((clientX / width) * 2 - 1, -(clientY / height) * 2 + 1);
    raycaster.setFromCamera(ndc, camera);
    return Boolean(raycaster.ray.intersectPlane(boardPlane, hitPoint));
  }

  function componentDistance(index, x, y) {
    const component = board.components[index];
    const dx = Math.max(Math.abs(x - component.position[0]) - component.size[0] / 2, 0);
    const dy = Math.max(Math.abs(y - component.position[1]) - component.size[1] / 2, 0);
    return Math.hypot(dx, dy);
  }

  function hitTest(x, y, pad) {
    let best = -1;
    let bestDistance = Infinity;
    for (let i = 0; i < board.components.length; i += 1) {
      const distance = componentDistance(i, x, y);
      if (distance > pad) continue;
      const component = board.components[i];
      const centerDistance = Math.hypot(x - component.position[0], y - component.position[1]);
      const score = distance * 10 + centerDistance;
      if (score < bestDistance) {
        bestDistance = score;
        best = i;
      }
    }
    return best;
  }

  function slotFor(index, currentSlot) {
    const other = 1 - currentSlot;
    // Reuse the current slot when it is free (first hover goes to A), otherwise
    // take the free slot. If both are still retracting, take the one with less
    // progress so a rapid third switch cuts the smallest amount of motion.
    if (slots[currentSlot].index < 0) return currentSlot;
    if (slots[other].index < 0) return other;
    return slots[0].value <= slots[1].value ? 0 : 1;
  }

  function activate(index, mode) {
    if (resumeOpen) return;
    const component = board.components[index];
    if (activeIndex === index) {
      activeMode = mode;
      slots[activeSlot].target = 1;
      closeTimer = 0;
      overComponent = true;
      return;
    }

    if (activeIndex >= 0) slots[activeSlot].target = 0;

    const nextSlot = slotFor(index, activeSlot);
    const slot = slots[nextSlot];
    if (slot.index !== index) {
      // Reusing a still-retracting slot is rare (A->B->C inside ~300 ms); start
      // the new part from that low progress instead of jumping it to full.
      slot.value = slot.index < 0 ? 0 : Math.min(slot.value, 0.08);
      slot.velocity = 0;
      slot.index = index;
      slot.centroidX = component.position[0];
      slot.centroidY = component.position[1];
      slotUniforms[nextSlot].hover.value = index;
      slotUniforms[nextSlot].centroid.value.set(component.position[0], component.position[1]);
    }
    slot.target = 1;

    activeSlot = nextSlot;
    activeIndex = index;
    activeMode = mode;
    closeTimer = 0;
    overComponent = true;
    title.setSlot(nextSlot, index, component, getContent(component.id).title);
    // Position before the fade-in class is applied, so the panel never appears
    // at its stale transform for one frame.
    overlay.showPanel(index, camera, window.innerWidth, window.innerHeight);
  }

  function deactivate() {
    if (activeIndex >= 0) slots[activeSlot].target = 0;
    activeIndex = -1;
    activeMode = null;
    closeTimer = 0;
    overComponent = false;
    overlay.hidePanel();
  }

  function scheduleClose() {
    if (activeMode === 'hover' && closeTimer <= 0) closeTimer = CLOSE_DELAY;
  }

  function cancelClose() {
    closeTimer = 0;
  }

  function refreshMouseHover() {
    if (resumeOpen || pointerKind === 'touch' || activeMode === 'locked') return;
    if (!pointerInside) {
      overBoard = false;
      overComponent = false;
      if (activeMode === 'hover') scheduleClose();
      return;
    }
    if (overlay.isPanelHovered() || overlay.isGuideHovered()) {
      overBoard = false;
      overComponent = false;
      return;
    }
    if (!raycastAt(pointerX, pointerY)) {
      overBoard = false;
      overComponent = false;
      if (activeMode === 'hover') scheduleClose();
      return;
    }

    const x = hitPoint.x;
    const y = hitPoint.y;
    rawMouseX = x;
    rawMouseY = y;
    overBoard = Math.abs(x) <= board.width / 2 && Math.abs(y) <= board.height / 2;
    if (!overBoard) {
      overComponent = false;
      if (activeMode === 'hover') scheduleClose();
      return;
    }

    if (dismissed) {
      // Keep a manually closed panel closed until the pointer leaves the part.
      const stillOver = hitTest(x, y, EXIT_PAD) >= 0;
      overComponent = stillOver;
      if (!stillOver) dismissed = false;
      return;
    }

    // Hysteresis: keep the current component until the pointer leaves the wider
    // exit pad, otherwise require the smaller enter pad to open a new one.
    if (activeMode === 'hover' && activeIndex >= 0 && componentDistance(activeIndex, x, y) <= EXIT_PAD) {
      overComponent = true;
      cancelClose();
      return;
    }

    const next = hitTest(x, y, ENTER_PAD);
    if (next >= 0) {
      overComponent = true;
      cancelClose();
      if (next !== activeIndex || activeMode !== 'hover') activate(next, 'hover');
    } else {
      overComponent = false;
      if (activeMode === 'hover') scheduleClose();
    }
  }

  function updateEdgePan(dt) {
    let targetX = 0;
    let targetY = 0;
    const enabled =
      !resumeOpen &&
      edgeCooldown <= 0 &&
      !coarsePointer &&
      pointerKind !== 'touch' &&
      pointerInside &&
      !overlay.isPanelHovered() &&
      !overlay.isGuideHovered();
    if (enabled) {
      const width = Math.max(1, window.innerWidth);
      const height = Math.max(1, window.innerHeight);
      const zoneX = width * EDGE_ZONE;
      const zoneY = height * EDGE_ZONE;
      if (pointerX < zoneX) targetX = -(1 - pointerX / zoneX);
      else if (pointerX > width - zoneX) targetX = (pointerX - (width - zoneX)) / zoneX;
      if (pointerY < zoneY) targetY = 1 - pointerY / zoneY;
      else if (pointerY > height - zoneY) targetY = -(pointerY - (height - zoneY)) / zoneY;
    }

    const speed = EDGE_SPEED * cameraState.targetZoom;
    const blend = 1 - Math.exp(-8 * dt);
    edgeVelocityX += (targetX * speed - edgeVelocityX) * blend;
    edgeVelocityY += (targetY * speed - edgeVelocityY) * blend;
    if (Math.abs(edgeVelocityX) > 0.04 || Math.abs(edgeVelocityY) > 0.04) {
      panCamera(cameraState, edgeVelocityX * dt, edgeVelocityY * dt);
    }
    if (edgeCooldown > 0) edgeCooldown -= dt;
  }

  // --- Touch ---------------------------------------------------------------
  function touchDistance() {
    if (!pinch) return 1;
    const a = touching.get(pinch.a);
    const b = touching.get(pinch.b);
    if (!a || !b) return 1;
    return Math.hypot(a.x - b.x, a.y - b.y);
  }

  function handleTap(clientX, clientY) {
    if (!raycastAt(clientX, clientY)) {
      if (activeMode === 'locked') deactivate();
      return;
    }
    const index = hitTest(hitPoint.x, hitPoint.y, ENTER_PAD);
    if (index >= 0) activate(index, 'locked');
    else if (activeMode === 'locked') deactivate();
  }

  function onPointerDown(event) {
    if (resumeOpen) return;
    pointerX = event.clientX;
    pointerY = event.clientY;
    pointerInside = true;
    if (event.pointerType) pointerKind = event.pointerType;

    if (event.pointerType === 'mouse' || event.pointerType === 'pen') {
      if (activeMode !== 'locked') return;
      if (!raycastAt(event.clientX, event.clientY)) {
        deactivate();
        return;
      }
      const index = hitTest(hitPoint.x, hitPoint.y, ENTER_PAD);
      if (index >= 0) {
        openComponent(index, 'locked', true);
      } else {
        deactivate();
      }
      return;
    }

    const now = performance.now();
    touching.set(event.pointerId, {
      x: event.clientX,
      y: event.clientY,
      lastX: event.clientX,
      lastY: event.clientY,
      startX: event.clientX,
      startY: event.clientY,
      start: now,
      moved: false,
    });
    if (canvas.setPointerCapture) {
      try {
        canvas.setPointerCapture(event.pointerId);
      } catch {
        /* capture is best-effort */
      }
    }

    if (touching.size === 1) {
      drag = {
        id: event.pointerId,
        startX: event.clientX,
        startY: event.clientY,
        lastX: event.clientX,
        lastY: event.clientY,
        start: now,
        moved: false,
      };
      pinch = null;
    } else if (touching.size === 2) {
      const ids = Array.from(touching.keys());
      pinch = { a: ids[0], b: ids[1], startDistance: 1, startZoom: cameraState.targetZoom };
      pinch.startDistance = touchDistance();
      edgeCooldown = 0.8;
      drag = null;
    }
  }

  function onPointerMove(event) {
    pointerX = event.clientX;
    pointerY = event.clientY;
    pointerInside = true;
    if (event.pointerType) pointerKind = event.pointerType;

    const touch = touching.get(event.pointerId);
    if (!touch) return;
    touch.x = event.clientX;
    touch.y = event.clientY;

    if (pinch && touching.size >= 2) {
      const distance = touchDistance();
      if (pinch.startDistance > 4) {
        setCameraZoom(cameraState, pinch.startZoom * (distance / pinch.startDistance));
      }
      if (Math.abs(distance - pinch.startDistance) > 6) touch.moved = true;
      return;
    }

    if (drag && drag.id === event.pointerId) {
      const total = Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY);
      if (total > 7) drag.moved = true;
      if (drag.moved) {
        const dx = event.clientX - drag.lastX;
        const dy = event.clientY - drag.lastY;
        const worldPerPixel = cameraState.visibleWidth / Math.max(320, window.innerWidth);
        // A vertical drag covers more board-space y at the tilted view.
        panCamera(cameraState, -dx * worldPerPixel, (dy * worldPerPixel) / COS_TILT);
        cancelClose();
      }
      drag.lastX = event.clientX;
      drag.lastY = event.clientY;
      touch.moved = drag.moved;
    }
  }

  function onPointerUp(event) {
    if (event.pointerType !== 'touch' && event.pointerType !== 'pen') return;
    const touch = touching.get(event.pointerId);
    touching.delete(event.pointerId);

    if (pinch) {
      if (touching.size < 2) {
        pinch = null;
        drag = null;
      }
      return;
    }
    if (!drag || drag.id !== event.pointerId) return;

    const tap = !drag.moved && touch && performance.now() - drag.start < 520;
    drag = null;
    if (tap) handleTap(event.clientX, event.clientY);
  }

  function onPointerCancel(event) {
    touching.delete(event.pointerId);
    if (pinch && touching.size < 2) pinch = null;
    if (drag && drag.id === event.pointerId) drag = null;
  }

  // --- Public actions -------------------------------------------------------
  function openComponent(index, mode = 'locked', fly = true) {
    if (resumeOpen) return;
    const component = board.components[index];
    if (fly) {
      setCameraFocus(
        cameraState,
        component.position[0],
        component.position[1],
        Math.max(cameraState.targetZoom, GUIDE_ZOOM),
      );
      edgeCooldown = 1.0;
    }
    activate(index, mode);
  }

  function dismiss() {
    deactivate();
    dismissed = true;
  }

  function setResumeOpen(open) {
    resumeOpen = open;
    if (open) {
      deactivate();
      overBoard = false;
      overComponent = false;
      mouseStrength.value = 0;
      mouseStrength.target = 0;
      mouseStrength.velocity = 0;
      uniforms.uMouseStrength.value = 0;
      closeTimer = 0;
    }
    dismissed = false;
  }

  function handleKeyDown(event) {
    if (event.key === 'Escape') {
      if (overlay.isResumeOpen()) {
        overlay.setResumeOpen(false);
        return;
      }
      if (activeMode) {
        dismiss();
      }
    }
  }

  function handlePointerLeave() {
    pointerInside = false;
    overBoard = false;
    overComponent = false;
    if (activeMode === 'hover') scheduleClose();
  }

  function handleBlur() {
    handlePointerLeave();
  }

  function updateSlots(dt) {
    const reduced = reducedMotion();
    for (let i = 0; i < slots.length; i += 1) {
      const slot = slots[i];
      let omega = OMEGA_EXPLODE_OUT;
      if (slot.target > slot.value) omega = OMEGA_EXPLODE_IN;
      if (reduced) {
        slot.value = slot.target;
        slot.velocity = 0;
      } else {
        springStep(slot, slot.target, omega, dt);
      }
      if (
        Math.abs(slot.target - slot.value) < SNAP_EPSILON &&
        Math.abs(slot.velocity) < SNAP_VELOCITY
      ) {
        slot.value = slot.target;
        slot.velocity = 0;
      }
      if (slot.value < 0) {
        slot.value = 0;
        slot.velocity = 0;
      }
      if (slot.target === 0 && slot.value <= 0.0001 && slot.index >= 0) {
        slot.value = 0;
        slot.index = -1;
        slotUniforms[i].hover.value = -1;
        title.hideSlot(i);
      }
      slotUniforms[i].explode.value = slot.value;
      title.setProgress(i, slot.value);
    }
  }

  function updateActivation(dt, time, reduced) {
    const output = uniforms.uActivation.value;
    if (reduced) {
      for (let i = 0; i < ACTIVATION_COUNT; i += 1) {
        activationLevels[i] = 0;
        activationAttack[i] = 0;
        output[i] = 0;
      }
      return;
    }
    if (activationOverride) return;

    if (!activationPhaseReady) {
      for (let t = 0; t < traceTimings.length; t += 1) {
        const timing = traceTimings[t];
        timing.previous = fract(
          timing.length * 0.045 - time * timing.speed + timing.phase + 0.5,
        );
      }
      activationPhaseReady = true;
    } else {
      for (let t = 0; t < traceTimings.length; t += 1) {
        const timing = traceTimings[t];
        const phase = fract(
          timing.length * 0.045 - time * timing.speed + timing.phase + 0.5,
        );
        // The belt phase decreases; a crest at phase 0 is reached when the
        // value wraps from ~0 back up to ~1.
        if (phase > timing.previous + 0.5 && timing.target >= 0) {
          activationAttack[timing.target] = ACTIVATION_ATTACK;
        }
        timing.previous = phase;
      }
    }

    const attackBlend = 1 - Math.exp(-dt / ACTIVATION_ATTACK);
    const decay = Math.exp(-dt / ACTIVATION_DECAY);
    for (let i = 0; i < ACTIVATION_COUNT; i += 1) {
      if (activationAttack[i] > 0) {
        activationAttack[i] = Math.max(0, activationAttack[i] - dt);
        activationLevels[i] += (1 - activationLevels[i]) * attackBlend;
      } else {
        activationLevels[i] *= decay;
        if (activationLevels[i] < 0.002) activationLevels[i] = 0;
      }
    }

    // The MCU is the source, not a destination: a subtler steady breath at a
    // slow 1.2 s period instead of discrete arrival pulses.
    activationLevels[0] = 0.18 * (0.5 + 0.5 * Math.sin((time * TAU) / MCU_BREATH_PERIOD));

    for (let i = 0; i < ACTIVATION_COUNT; i += 1) output[i] = activationLevels[i];
  }

  function update(dt) {
    refreshMouseHover();
    updateSlots(dt);

    if (closeTimer > 0) {
      closeTimer -= dt;
      if (closeTimer <= 0) {
        closeTimer = 0;
        if (overlay.isPanelHovered()) closeTimer = CLOSE_DELAY;
        else if (activeMode === 'hover') deactivate();
      }
    }

    const convergeTarget =
      !resumeOpen &&
      pointerInside &&
      pointerKind !== 'touch' &&
      overBoard &&
      !overComponent &&
      !overlay.isPanelHovered() &&
      !overlay.isGuideHovered()
        ? 1
        : 0;
    mouseStrength.target = convergeTarget;
    if (reducedMotion()) {
      mouseStrength.value = convergeTarget;
      mouseStrength.velocity = 0;
    } else {
      springStep(mouseStrength, mouseStrength.target, OMEGA_CONVERGE, dt);
    }
    if (
      Math.abs(mouseStrength.target - mouseStrength.value) < SNAP_EPSILON &&
      Math.abs(mouseStrength.velocity) < SNAP_VELOCITY
    ) {
      mouseStrength.value = mouseStrength.target;
      mouseStrength.velocity = 0;
    }
    if (mouseStrength.value < 0.0005) {
      mouseStrength.value = 0;
      mouseStrength.velocity = 0;
    }
    uniforms.uMouseStrength.value = mouseStrength.value;

    // Damped cursor (~80 ms) separate from the raw raycast point; converge uses
    // this value so points glide instead of twitching with every mouse event.
    if (reducedMotion()) {
      smoothMouseX = rawMouseX;
      smoothMouseY = rawMouseY;
    } else {
      const blend = 1 - Math.exp(-dt / MOUSE_SMOOTH_TAU);
      smoothMouseX += (rawMouseX - smoothMouseX) * blend;
      smoothMouseY += (rawMouseY - smoothMouseY) * blend;
    }
    uniforms.uMouse.value.set(smoothMouseX, smoothMouseY, 0);

    updateActivation(dt, uniforms.uTime.value, reducedMotion());
    updateEdgePan(dt);
  }

  canvas.addEventListener('pointerdown', onPointerDown, { passive: true });
  window.addEventListener('pointermove', onPointerMove, { passive: true });
  window.addEventListener('pointerup', onPointerUp, { passive: true });
  window.addEventListener('pointercancel', onPointerCancel, { passive: true });
  document.addEventListener('pointerleave', handlePointerLeave, { passive: true });
  window.addEventListener('blur', handleBlur);
  window.addEventListener('keydown', handleKeyDown);

  coarseQuery.addEventListener?.('change', (event) => {
    coarsePointer = event.matches;
  });

  return {
    update,
    openComponent,
    dismiss,
    setResumeOpen,
    getActiveIndex: () => activeIndex,
    getMode: () => activeMode,
    // --- Debug / evidence hooks (no effect unless explicitly called) ---------
    debugHover(index) {
      activate(index, 'hover');
    },
    debugLeave() {
      deactivate();
    },
    debugFocus(x, y, zoom) {
      setCameraFocus(cameraState, x, y, zoom);
    },
    debugScreenOf(index) {
      const component = board.components[index];
      return this.debugScreenAt(
        component.position[0],
        component.position[1],
        board.surface + component.height * 0.5,
      );
    },
    debugScreenAt(x, y, z = board.surface) {
      _debugPoint.set(x, y, z);
      _debugPoint.project(camera);
      return [
        (_debugPoint.x * 0.5 + 0.5) * window.innerWidth,
        (-_debugPoint.y * 0.5 + 0.5) * window.innerHeight,
      ];
    },
    debugSetActivation(values) {
      activationOverride = true;
      const output = uniforms.uActivation.value;
      for (let i = 0; i < ACTIVATION_COUNT; i += 1) {
        const value = values[i] || 0;
        activationLevels[i] = value;
        activationAttack[i] = 0;
        output[i] = value;
      }
    },
    debugReleaseActivation() {
      activationOverride = false;
    },
    debugFloatAt(x, y) {
      return boardFloat(x, y, uniforms.uTime.value, uniforms.uMotion.value);
    },
    debugComponentFloat(index) {
      const component = board.components[index];
      return componentFloat(
        component.position[0],
        component.position[1],
        index,
        uniforms.uTime.value,
        uniforms.uMotion.value,
      );
    },
    debugSetProgress(slotIndex, value) {
      const slot = slots[slotIndex];
      slot.value = value;
      slot.target = value;
      slot.velocity = 0;
      slotUniforms[slotIndex].explode.value = value;
      title.setProgress(slotIndex, value);
    },
    debugState() {
      return {
        a: {
          index: slots[0].index,
          value: slots[0].value,
          target: slots[0].target,
          velocity: slots[0].velocity,
        },
        b: {
          index: slots[1].index,
          value: slots[1].value,
          target: slots[1].target,
          velocity: slots[1].velocity,
        },
        mouseStrength: mouseStrength.value,
        mouse: [smoothMouseX, smoothMouseY],
      };
    },
  };
}
