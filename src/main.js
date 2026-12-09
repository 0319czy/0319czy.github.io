import * as THREE from 'three';
import './styles.css';
import { palette } from './palette.js';
import { board } from './data/board.js';
import { generatePointCloud, createPointGeometry } from './pointCloud.js';
import {
  createCamera,
  createCameraState,
  updateCamera,
  resizeCamera,
  introZoomFor,
  snapCamera,
  setCameraZoom,
  zoomCameraBy,
} from './camera.js';
import { createTitleLayer } from './titleLayer.js';
import { createOverlay } from './overlay.js';
import { createInteraction } from './interaction.js';
import vertexShader from './shaders/points.vert.glsl?raw';
import fragmentShader from './shaders/points.frag.glsl?raw';

const app = document.querySelector('#app');
const loading = document.querySelector('#loading');
const TAU = Math.PI * 2;

const scene = new THREE.Scene();
scene.background = new THREE.Color(palette.background);

const renderer = new THREE.WebGLRenderer({
  antialias: false,
  alpha: false,
  stencil: false,
  powerPreference: 'high-performance',
});
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.1;
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
app.appendChild(renderer.domElement);

const aspect = window.innerWidth / Math.max(1, window.innerHeight);
const camera = createCamera(aspect);
const cameraState = createCameraState(aspect);

const pointData = generatePointCloud();
console.info(
  `[pcb-cloud] generated ${pointData.count.toLocaleString('en-US')} points`,
  pointData.counts,
);
const geometry = createPointGeometry(pointData);

const motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
let reducedMotion = motionQuery.matches;

const uniforms = {
  uTime: { value: 0 },
  uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, 2) },
  uMotion: { value: reducedMotion ? 0 : 1 },
  uRadarAngle: { value: -Math.PI * 0.38 },
  uMouse: { value: new THREE.Vector3() },
  uMouseStrength: { value: 0 },
  uHoverA: { value: -1 },
  uHoverB: { value: -1 },
  uExplodeA: { value: 0 },
  uExplodeB: { value: 0 },
  uHoverCentroidA: { value: new THREE.Vector2() },
  uHoverCentroidB: { value: new THREE.Vector2() },
  uActivation: { value: new Float32Array(board.components.length) },
  uBoardColor: { value: new THREE.Color(palette.board) },
  uBoardAltColor: { value: new THREE.Color(palette.boardAlt) },
  uTraceColor: { value: new THREE.Color(palette.trace) },
  uTraceHotColor: { value: new THREE.Color(palette.traceHot) },
  uComponentColor: { value: new THREE.Color(palette.component) },
  uPinColor: { value: new THREE.Color(palette.pin) },
  uViaColor: { value: new THREE.Color(palette.via) },
  uRadarColor: { value: new THREE.Color(palette.radar) },
};

const material = new THREE.ShaderMaterial({
  uniforms,
  vertexShader,
  fragmentShader,
  transparent: true,
  depthWrite: false,
  depthTest: true,
  blending: THREE.AdditiveBlending,
});
const points = new THREE.Points(geometry, material);
points.frustumCulled = false;
scene.add(points);

// Faint radar range rings + a single rotating sweep line. Kept very quiet so
// the point cloud remains the subject; both freeze with reduced motion.
const radarOverlay = new THREE.Group();
const radarColor = new THREE.Color(palette.radar);
for (const radius of [20, 35, 50, 65, 78]) {
  const ringPoints = [];
  const segments = 180;
  for (let i = 0; i < segments; i += 1) {
    const angle = (i / segments) * TAU;
    ringPoints.push(new THREE.Vector3(Math.cos(angle) * radius, Math.sin(angle) * radius, 0.16));
  }
  const ringGeometry = new THREE.BufferGeometry().setFromPoints(ringPoints);
  const ringMaterial = new THREE.LineDashedMaterial({
    color: radarColor,
    transparent: true,
    opacity: 0.18,
    dashSize: 1.4,
    gapSize: 6.5,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const ring = new THREE.LineLoop(ringGeometry, ringMaterial);
  ring.computeLineDistances();
  ring.renderOrder = 2;
  radarOverlay.add(ring);
}

const sweepGeometry = new THREE.BufferGeometry().setFromPoints([
  new THREE.Vector3(0, 0, 0.22),
  new THREE.Vector3(79, 0, 0.22),
]);
const sweepMaterial = new THREE.LineBasicMaterial({
  color: radarColor,
  transparent: true,
  opacity: 0.34,
  depthWrite: false,
  blending: THREE.AdditiveBlending,
});
const sweepLine = new THREE.Line(sweepGeometry, sweepMaterial);
sweepLine.renderOrder = 3;
radarOverlay.add(sweepLine);
scene.add(radarOverlay);

// The camera opens on the full board, then eases in to the MCU after ~1.2 s.
// Reduced-motion visitors skip the intro and land on the closer view directly.
cameraState.targetFocus.set(0, 2);
let introDone = false;
let introTimer = 0;

function cancelIntro() {
  if (introTimer) {
    clearTimeout(introTimer);
    introTimer = 0;
  }
  introDone = true;
}

function startIntro() {
  if (introDone) return;
  cancelIntro();
  setCameraZoom(cameraState, introZoomFor(camera.aspect));
}

function snapToIntro() {
  cancelIntro();
  setCameraZoom(cameraState, introZoomFor(camera.aspect));
  snapCamera(camera, cameraState);
}

if (reducedMotion) {
  snapToIntro();
} else {
  introTimer = window.setTimeout(startIntro, 1200);
}

const titleLayer = createTitleLayer(scene, uniforms.uPixelRatio.value, pointData);

let interaction = null;
const overlay = createOverlay({
  onGuideActivate: (_id, index) => {
    if (interaction) interaction.openComponent(index, 'locked', true);
  },
  onKeyboardActivate: (_id, index) => {
    if (interaction) interaction.openComponent(index, 'locked', true);
  },
  onPanelClose: () => {
    if (interaction) interaction.dismiss();
  },
  onResumeChange: (open) => {
    if (interaction) interaction.setResumeOpen(open);
  },
});

interaction = createInteraction({
  renderer,
  camera,
  cameraState,
  uniforms,
  overlay,
  title: titleLayer,
  getReducedMotion: () => reducedMotion,
});

// Read-only evidence hooks for the headless capture / smoothness scripts.
// Nothing here runs unless a script calls it.
window.__pcbCloud = {
  uniforms,
  interaction,
  titleLayer,
  camera,
  cameraState,
  pointData,
  board,
};

function handleWheel(event) {
  if (overlay.isResumeOpen()) return;
  event.preventDefault();
  if (!introDone) cancelIntro();
  const modeScale = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 100 : 1;
  const delta = event.deltaY * modeScale;
  if (!delta) return;
  zoomCameraBy(cameraState, Math.exp(-delta * 0.0014));
}
renderer.domElement.addEventListener('wheel', handleWheel, { passive: false });

function handleMotionChange(event) {
  reducedMotion = event.matches;
  uniforms.uMotion.value = reducedMotion ? 0 : 1;
  if (reducedMotion) snapToIntro();
}
if (typeof motionQuery.addEventListener === 'function') {
  motionQuery.addEventListener('change', handleMotionChange);
} else if (typeof motionQuery.addListener === 'function') {
  motionQuery.addListener(handleMotionChange);
}

function resize() {
  const width = Math.max(1, window.innerWidth);
  const height = Math.max(1, window.innerHeight);
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  renderer.setPixelRatio(dpr);
  renderer.setSize(width, height);
  uniforms.uPixelRatio.value = dpr;
  titleLayer.setPixelRatio(dpr);
  camera.aspect = width / height;
  resizeCamera(camera, cameraState, camera.aspect);
  overlay.resize();
}
window.addEventListener('resize', resize);

let last = performance.now();
let firstFrame = true;

function render(now) {
  const delta = Math.min(0.05, Math.max(0, (now - last) / 1000));
  last = now;

  if (!reducedMotion) {
    uniforms.uTime.value += delta;
    uniforms.uRadarAngle.value = (uniforms.uRadarAngle.value + delta * 0.72) % TAU;
  }
  sweepLine.rotation.z = uniforms.uRadarAngle.value;

  updateCamera(camera, cameraState, delta);
  camera.updateMatrixWorld();

  interaction.update(delta);
  titleLayer.setTime(uniforms.uTime.value, uniforms.uMotion.value);
  overlay.updatePanel(camera, window.innerWidth, window.innerHeight);
  overlay.updateGuides(
    camera,
    window.innerWidth,
    window.innerHeight,
    !overlay.isResumeOpen(),
  );

  renderer.render(scene, camera);

  if (firstFrame) {
    firstFrame = false;
    // Hide immediately rather than fading: the first frame is the hand-off point
    // and removing the layer avoids any compositor ghost over the board.
    loading.remove();
    // Build title caches during startup and compile the title shader once, so
    // the first hover and the first component switch are frame-stable.
    titleLayer.warm();
    window.setTimeout(() => titleLayer.prewarm(renderer, scene, camera), 180);
  }

  requestAnimationFrame(render);
}
requestAnimationFrame(render);
