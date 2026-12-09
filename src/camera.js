import * as THREE from 'three';
import { board } from './data/board.js';

/**
 * Camera state for the top-down board view.
 *
 * The state owns a zoom factor rather than a raw distance: zoom 1 is the full
 * board fit, 2.5 is the closest wheel position. The intro eases from 1 to the
 * zoom that shows ~57% of the board width; wheel/trackpad input moves the
 * target and the position/focus are damped every frame.
 *
 * Entry points:
 *   setCameraFocus(state, x, y, zoom) -> fly to a component
 *   panCamera(state, dx, dy)          -> edge-of-screen panning
 *   setCameraZoom / zoomCameraBy      -> wheel and pinch
 */

const FOV = 38;
const HALF_FOV_TAN = Math.tan(THREE.MathUtils.degToRad(FOV) / 2);
export const TILT = THREE.MathUtils.degToRad(15.5); // from vertical
const FIT = 0.84;
const MIN_ZOOM = 1;
const MAX_ZOOM = 2.5;
// "Closer" framing: this fraction of the board width fills the viewport.
const INTRO_VISIBLE_FRACTION = 0.575;
// Let the focus drift slightly past the exact edge so the board rim can sit on
// the screen border instead of locking in the middle of a pan.
const OVERSCROLL = 8;
const ZOOM_DAMPING = 6.5;

const _offset = new THREE.Vector3();

function fitDistance(aspect) {
  const projectedHeight = board.height * Math.cos(TILT) + 5;
  const widthDistance = board.width / (2 * HALF_FOV_TAN * Math.max(0.3, aspect) * FIT);
  const heightDistance = projectedHeight / (2 * HALF_FOV_TAN * FIT);
  return Math.max(widthDistance, heightDistance);
}

function visibleWidth(aspect, distance) {
  return 2 * HALF_FOV_TAN * aspect * distance;
}

function cameraOffsetInto(out, distance) {
  return out.set(0, -Math.sin(TILT) * distance, Math.cos(TILT) * distance);
}

function deriveTarget(state) {
  cameraOffsetInto(_offset, state.targetDistance);
  state.targetPosition.copy(state.targetFocus).add(_offset);
}

/** Zoom that makes the board width cover ~57.5% of the viewport. */
export function introZoomFor(aspect) {
  const full = fitDistance(aspect);
  const fullVisibleWidth = visibleWidth(aspect, full);
  const zoom = fullVisibleWidth / (INTRO_VISIBLE_FRACTION * board.width);
  return THREE.MathUtils.clamp(zoom, MIN_ZOOM, MAX_ZOOM);
}

function updateFocusBounds(state, zoom) {
  const distance = state.fullDistance / Math.max(MIN_ZOOM, zoom);
  const halfVisibleWidth = visibleWidth(state.aspect, distance) / 2;
  const halfVisibleHeight = (2 * HALF_FOV_TAN * distance) / 2;
  state.bounds.x = Math.max(0, board.width / 2 - halfVisibleWidth + OVERSCROLL);
  state.bounds.y = Math.max(0, board.height / 2 - halfVisibleHeight + OVERSCROLL);
}

export function createCameraState(aspect) {
  const fullDistance = fitDistance(aspect);
  const state = {
    position: new THREE.Vector3(0, 0, 0),
    targetPosition: new THREE.Vector3(0, 0, 0),
    focus: new THREE.Vector3(0, 0, 0),
    targetFocus: new THREE.Vector3(0, 0, 0),
    distance: fullDistance,
    targetDistance: fullDistance,
    zoom: 1,
    targetZoom: 1,
    fullDistance,
    aspect,
    visibleWidth: visibleWidth(aspect, fullDistance),
    bounds: { x: 0, y: 0 },
    damping: 5.4,
  };
  updateFocusBounds(state, 1);
  deriveTarget(state);
  state.position.copy(state.targetPosition);
  return state;
}

export function createCamera(aspect) {
  const camera = new THREE.PerspectiveCamera(FOV, aspect, 0.1, 900);
  const state = createCameraState(aspect);
  camera.position.copy(state.position);
  camera.lookAt(state.focus);
  return camera;
}

export function resizeCamera(camera, state, aspect) {
  camera.aspect = aspect;
  camera.updateProjectionMatrix();
  state.aspect = aspect;
  state.fullDistance = fitDistance(aspect);
  state.distance = state.fullDistance / state.zoom;
  state.targetDistance = state.fullDistance / state.targetZoom;
  updateFocusBounds(state, state.targetZoom);
  state.targetFocus.x = THREE.MathUtils.clamp(state.targetFocus.x, -state.bounds.x, state.bounds.x);
  state.targetFocus.y = THREE.MathUtils.clamp(state.targetFocus.y, -state.bounds.y, state.bounds.y);
  deriveTarget(state);
}

export function setCameraZoom(state, zoom) {
  state.targetZoom = THREE.MathUtils.clamp(zoom, MIN_ZOOM, MAX_ZOOM);
  updateFocusBounds(state, state.targetZoom);
}

export function zoomCameraBy(state, factor) {
  setCameraZoom(state, state.targetZoom * factor);
}

/** Fly to a component: pan focus (board units) and optionally set the zoom. */
export function setCameraFocus(state, x, y, zoom = state.targetZoom) {
  state.targetZoom = THREE.MathUtils.clamp(zoom, MIN_ZOOM, MAX_ZOOM);
  updateFocusBounds(state, state.targetZoom);
  state.targetFocus.x = THREE.MathUtils.clamp(x, -state.bounds.x, state.bounds.x);
  state.targetFocus.y = THREE.MathUtils.clamp(y, -state.bounds.y, state.bounds.y);
}

/** Nudge the target focus from pointer position (edge pan). */
export function panCamera(state, dx, dy) {
  setCameraFocus(state, state.targetFocus.x + dx, state.targetFocus.y + dy);
}

/**
 * Jump straight to the current target (used to skip the intro for
 * prefers-reduced-motion). No interpolation, no zoom animation.
 */
export function snapCamera(camera, state) {
  state.zoom = state.targetZoom;
  state.distance = state.fullDistance / state.zoom;
  state.targetDistance = state.distance;
  updateFocusBounds(state, state.targetZoom);
  state.targetFocus.x = THREE.MathUtils.clamp(state.targetFocus.x, -state.bounds.x, state.bounds.x);
  state.targetFocus.y = THREE.MathUtils.clamp(state.targetFocus.y, -state.bounds.y, state.bounds.y);
  deriveTarget(state);
  state.position.copy(state.targetPosition);
  state.focus.copy(state.targetFocus);
  camera.position.copy(state.position);
  camera.lookAt(state.focus);
}

export function updateCamera(camera, state, delta) {
  const dt = Math.min(delta, 0.05);
  const zoomBlend = 1 - Math.exp(-ZOOM_DAMPING * dt);
  state.zoom += (state.targetZoom - state.zoom) * zoomBlend;
  state.zoom = THREE.MathUtils.clamp(state.zoom, MIN_ZOOM, MAX_ZOOM);
  state.distance = state.fullDistance / state.zoom;
  state.targetDistance = state.fullDistance / state.targetZoom;

  updateFocusBounds(state, state.targetZoom);
  state.targetFocus.x = THREE.MathUtils.clamp(state.targetFocus.x, -state.bounds.x, state.bounds.x);
  state.targetFocus.y = THREE.MathUtils.clamp(state.targetFocus.y, -state.bounds.y, state.bounds.y);
  deriveTarget(state);

  const blend = 1 - Math.exp(-state.damping * dt);
  state.position.lerp(state.targetPosition, blend);
  state.focus.lerp(state.targetFocus, blend);
  camera.position.copy(state.position);
  camera.lookAt(state.focus);
}
