// Point-cloud fragment stage: soft sprites, signal-flow belt and radar tail.
// Colours arrive as uniforms from src/palette.js so the palette stays swappable.

uniform float uTime;
uniform float uRadarAngle;
uniform float uMotion;

uniform vec3 uBoardColor;
uniform vec3 uBoardAltColor;
uniform vec3 uTraceColor;
uniform vec3 uTraceHotColor;
uniform vec3 uComponentColor;
uniform vec3 uPinColor;
uniform vec3 uViaColor;
uniform vec3 uRadarColor;

varying float vComponent;
varying float vKind;
varying float vTraceDist;
varying float vTraceSeed;
varying float vRand;
varying vec2 vBoardPosition;
varying float vDepth;
varying float vConverge;
varying float vFade;
varying float vHover;
varying float vActivation;

const float TAU = 6.28318530718;

void main() {
  if (vFade < 0.02) discard;

  // Round, soft sprite without a texture: a broad halo plus a warm core.
  vec2 sprite = gl_PointCoord - 0.5;
  float radius = length(sprite);
  float halo = 1.0 - smoothstep(0.12, 0.5, radius);
  float core = 1.0 - smoothstep(0.0, 0.15, radius);
  float mask = clamp(halo * 0.66 + core * 0.62, 0.0, 1.0);
  if (mask < 0.015) discard;

  vec3 color = uBoardColor;
  float brightness = 0.7 + vRand * 0.18;

  if (vKind > 0.5 && vKind < 1.5) {
    // --- Trace breathing light belt -----------------------------------------
    // fract(distance * k - time * speed) marches outward from the MCU end.
    float speed = 0.55 + fract(vTraceSeed * 5.31) * 0.35;
    float phase = fract(vTraceSeed * 3.17 + 0.15);
    // Crest at wave = 0. min(wave, 1-wave) keeps the profile continuous across
    // the wrap, so the CPU can detect an arrival as the phase wrapping to 0.
    float wave = fract(vTraceDist * 0.045 - uTime * speed + phase + 0.5);
    float crestDistance = min(wave, 1.0 - wave);
    float band = exp(-pow(crestDistance * 6.0, 2.0));
    float breathing = 0.84 + 0.16 * sin(uTime * 0.78 + vTraceSeed * TAU);
    brightness = 0.74 + 0.52 * breathing + band * 2.45 * uMotion;
    color = mix(uTraceColor, uTraceHotColor, band * 0.72);
  } else if (vKind > 1.5 && vKind < 2.5) {
    color = uComponentColor;
    brightness = 0.5 + vRand * 0.16;
  } else if (vKind > 2.5 && vKind < 3.5) {
    color = uPinColor;
    brightness = 0.62 + vRand * 0.1;
  } else if (vKind > 3.5) {
    color = mix(uViaColor, uRadarColor, 0.22);
    brightness = 0.58 + vRand * 0.1;
  } else {
    // Sparse FR4 fill alternates between two dim copper tones; it is deliberately
    // quiet so traces, pins and component bodies read first.
    color = mix(uBoardColor, uBoardAltColor, vRand * 0.8);
    brightness = 0.27 + vRand * 0.1;
  }

  // --- Hover lift ------------------------------------------------------------
  // The exploded part warms slightly while it lifts away and fades, so the
  // structured copy stays legible against the board instead of vanishing.
  if (vHover > 0.001) {
    color = mix(color, uTraceHotColor, vHover * 0.24);
    brightness += vHover * 0.5;
  }

  // --- Trace-light activation -------------------------------------------------
  // A belt crest reaching a component warms it briefly: additive brightness,
  // a copper-orange lean and an 8% point-size pulse in the vertex stage.
  if (vActivation > 0.001) {
    color = mix(color, uTraceHotColor, vActivation * 0.75);
    brightness += vActivation * 0.6;
  }

  // --- Converge glow ---------------------------------------------------------
  // Points near the cursor brighten and shift toward hot copper; traces get a
  // little extra so the light belt still leads the eye while it tightens.
  float convergeGlow = vConverge * (vKind > 0.5 && vKind < 1.5 ? 1.35 : 0.95);
  brightness += convergeGlow * 1.15;
  color = mix(color, uTraceHotColor, clamp(convergeGlow * 0.5, 0.0, 0.72));

  // --- Radar sweep -----------------------------------------------------------
  // ahead = 0 at the leading edge. exp() gives a trailing flash that fades over
  // roughly one second at the current sweep speed; points ahead of the beam are
  // dark because ahead wraps near TAU.
  float angle = atan(vBoardPosition.y, vBoardPosition.x);
  float ahead = mod(uRadarAngle - angle + TAU, TAU);
  float trail = exp(-ahead * 3.1);
  float radar = trail * mix(0.42, 1.0, uMotion);
  color = mix(color, uRadarColor, radar * 0.7);
  brightness += radar * 1.7;

  // Slow twinkle from the per-point random value. Frozen for reduced motion.
  float twinkleScale = vKind < 0.5 ? 0.45 : 0.28;
  float twinkle = 1.0 + uMotion * twinkleScale * sin(uTime * 2.15 + vRand * 43.0);
  float globalBreath = 0.95 + 0.05 * sin(uTime * 0.52) * uMotion;

  float intensity = brightness * twinkle * globalBreath * (1.0 - vDepth * 0.18);
  float alpha = mask * (0.75 + 0.25 * core) * vFade;
  gl_FragColor = vec4(color * intensity, alpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
