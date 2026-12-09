/**
 * CPU mirror of the floating-sheet shader (points.vert.glsl / titleLayer.js).
 *
 * The GLSL copy is intentionally hand-written in the shaders; these constants
 * must stay in sync. They are used by the headless smoothness evidence hooks
 * (and are the reference for the float parameters quoted in the report).
 */

export const FLOAT = {
  // Slow travelling height waves. Spatial frequencies are low enough that
  // neighbouring 1.1-unit grid points stay in phase and rows keep their shape.
  wave1: { kx: 0.105, ky: 0.042, omega: 0.9, amplitude: 0.18, phase: 0 },
  wave2: { kx: -0.061, ky: 0.118, omega: 0.72, amplitude: 0.13, phase: 1.7 },
  // Rigid component bob: one shared offset for every point of a component.
  bobAmplitude: 0.8,
  bobOmega: 0.55,
  bobPhaseStep: 1.9,
};

export function boardFloat(x, y, time, motion = 1) {
  const t = time * motion;
  const w1 = Math.sin(
    (x * FLOAT.wave1.kx + y * FLOAT.wave1.ky) -
      t * FLOAT.wave1.omega +
      FLOAT.wave1.phase,
  );
  const w2 = Math.sin(
    (x * FLOAT.wave2.kx + y * FLOAT.wave2.ky) -
      t * FLOAT.wave2.omega +
      FLOAT.wave2.phase,
  );
  return w1 * FLOAT.wave1.amplitude + w2 * FLOAT.wave2.amplitude;
}

export function componentBob(index, time, motion = 1) {
  return Math.sin(time * motion * FLOAT.bobOmega + index * FLOAT.bobPhaseStep) * FLOAT.bobAmplitude;
}

/** Total rigid float of a component: local sheet height plus its own bob. */
export function componentFloat(x, y, index, time, motion = 1) {
  return boardFloat(x, y, time, motion) + componentBob(index, time, motion);
}
