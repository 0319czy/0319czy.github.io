// Point-cloud vertex stage: procedural attributes -> screen-space glow sprites.
// The board is XY, height is Z; positions are deterministic and never jittered.
//
// Interaction is stateless per point and driven by two hover slots:
//   * converge  pulls nearby surface points toward the smoothed cursor
//   * explodeA/B expand the two hovered components (one retracting while the
//     next expands) as rigid, layer-lifted copies of their own geometry
// Both are driven by critically damped springs computed once per frame on the
// CPU, so uExplodeA/B and uMouseStrength arrive with continuous velocity.

uniform float uTime;
uniform float uPixelRatio;
uniform float uMotion;
uniform vec3 uMouse;
uniform float uMouseStrength;
uniform float uHoverA;
uniform float uHoverB;
uniform float uExplodeA;
uniform float uExplodeB;
uniform vec2 uHoverCentroidA;
uniform vec2 uHoverCentroidB;

attribute float aComponent;
attribute float aKind;
attribute float aTraceDist;
attribute float aTraceSeed;
attribute float aRand;
attribute float aHoverDelay;
attribute float aLift;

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

void main() {
  vec2 baseXY = position.xy;
  vec3 localPosition = position;

  float isTrace = (aKind > 0.5 && aKind < 1.5) ? 1.0 : 0.0;
  float matchA = (uHoverA > -0.5 && abs(aComponent - uHoverA) < 0.5) ? 1.0 : 0.0;
  float matchB = (uHoverB > -0.5 && abs(aComponent - uHoverB) < 0.5) ? 1.0 : 0.0;

  // Global explode drives fade and converge suppression; the staggered local
  // progress drives the actual displacement, so the wave sweeps centre-first.
  float rawExplode = max(matchA * uExplodeA, matchB * uExplodeB);
  float localA = smoothstep(aHoverDelay, aHoverDelay + 0.55, uExplodeA);
  float localB = smoothstep(aHoverDelay, aHoverDelay + 0.55, uExplodeB);
  float localExplode = matchA * localA + matchB * localB;
  vec2 hoverCentroid = matchA > 0.5 ? uHoverCentroidA : uHoverCentroidB;

  // --- Converge --------------------------------------------------------------
  // smoothstep()^2 falloff over ~15 board units: soft at the radius edge and
  // capped near the cursor so points never stack onto a single pixel. Traces get
  // a much smaller pull and cap, keeping their shape readable.
  vec2 toMouse = uMouse.xy - baseXY;
  float mouseFalloff = 1.0 - smoothstep(0.0, 15.0, length(toMouse));
  mouseFalloff *= mouseFalloff;
  float converge = uMouseStrength * mouseFalloff * (1.0 - rawExplode);
  float pullFactor = mix(0.2, 0.036, isTrace);
  vec2 displace = toMouse * (converge * pullFactor);
  float displaceLength = length(displace);
  float displaceCap = mix(3.2, 0.9, isTrace);
  if (displaceLength > displaceCap) displace *= displaceCap / displaceLength;
  localPosition.xy += displace;
  vConverge = converge;

  // --- Orderly explode -------------------------------------------------------
  // Every point scales by the same XY factor around the component centroid and
  // lifts by its own layer height. No tangential term, no aRand in the motion.
  if (rawExplode > 0.0001) {
    vec2 radial = baseXY - hoverCentroid;
    localPosition.xy += radial * (0.6 * localExplode);
    localPosition.z += localExplode * (1.0 + 4.5 * aLift);
  }
  vFade = 1.0 - rawExplode * 0.6;
  vHover = rawExplode;

  vec4 worldPosition = modelMatrix * vec4(localPosition, 1.0);
  vec4 mvPosition = viewMatrix * worldPosition;
  gl_Position = projectionMatrix * mvPosition;

  // Board and traces stay fine; traces and bodies get a little more presence.
  float kindScale = 0.9;
  if (isTrace > 0.5) kindScale = 1.32;
  else if (aKind > 1.5 && aKind < 2.5) kindScale = 1.62;
  else if (aKind > 2.5 && aKind < 3.5) kindScale = 1.92;
  else if (aKind > 3.5) kindScale = 1.45;

  float distanceAttenuation = 330.0 / max(45.0, -mvPosition.z);
  float size = kindScale * distanceAttenuation * uPixelRatio * (1.0 + vHover * 0.18);
  gl_PointSize = clamp(size, 1.5, 11.0 * uPixelRatio);

  vComponent = aComponent;
  vKind = aKind;
  vTraceDist = aTraceDist;
  vTraceSeed = aTraceSeed;
  vRand = aRand;
  vBoardPosition = baseXY;
  vDepth = clamp((-mvPosition.z - 90.0) / 240.0, 0.0, 1.0);
}
