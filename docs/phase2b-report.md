# PCB point-cloud — Phase 2b evidence

Path: `/home/czy/硬件项目/pcb-cloud`
Status: Phase 2b complete including the two owner addenda. Geometry is
deterministic and orderly; the board now floats as a coherent sheet with rigid
component bobs, the camera uses a 36-degree tilt, trace-light crests trigger
component activation glows, and converge/explode/title/panel handoffs use
continuous-velocity springs with two overlapping hover slots. All Phase 1/2
features still work.

## What changed

| Area | Change |
|---|---|
| FR4 fill | Random scatter replaced by an axis-aligned grid: pitch 1.1 board units, 0.8 margin, clipped to the outline, mounting holes (radius 4.9) and component footprints (+2.2). Every point sits at z = −0.02; no per-point z noise. |
| Outline / holes | Perimeter sampled at an even 0.62-unit pitch, corners shared exactly. Mounting holes use two uniform rings (r 3.55 / 4.35, 72 / 88 points). |
| Traces | Two exact parallel offsets (±0.33) built with mitered corners, then sampled at an even 0.42-unit pitch along each straight run. No lateral jitter, no random z. Corners keep their offset vertices exactly. |
| Vias | Outer and inner rings at uniform angular spacing (32 / 20 points, r 1.15 / 0.58). |
| Component bodies | Top faces sampled on a grid aligned to each component's axes (0.78 pitch, 0.62 edge pitch), top and bottom rims, four vertical corner lines, and now a grid on all four vertical faces (0.82 pitch, 0.62 height step) so the raised bodies read as volumes at 36 degrees. Cylinders are stacked wall rings at equal height steps (0.58) with equal angular spacing (0.55 unit of arc); caps are concentric rings. Header posts are a pad ring + a height-scaled stack of wall rings + a concentric cap at a true square pitch. |
| Pins | Leads at the data's uniform pitch, sampled at an even 0.4-unit step along their length; no random point placement. |
| Vertex shader | Positional z jitter removed. `aRand` now only reaches `vRand` for brightness/twinkle, never position. `aHoverDelay` (0–0.45), `aLift` (0–1), `aRigidX/Y` (component centroid) and the `uActivation[10]` uniform were added. |
| Explode | Two hover slots A/B. Each point moves by `radial * 0.6 * localT` around its component centroid (uniform 1.6× footprint), lifts by `localT * (1 + 4.5 * aLift)` (layer/height, not random), and has no tangential term. Fade is `1 − 0.6 * rawExplode` (40% at full). |
| Stagger | `aHoverDelay = 0.45 * clamp(distanceToCentroid / maxRadius)` (centre first). Shader: `localT = smoothstep(aHoverDelay, aHoverDelay + 0.55, uExplodeA/B)`. |
| Converge | `uMouse` is a damped copy of the raw raycast point (80 ms). Falloff is `smoothstep(0, 15, d)^2`, pull is 0.2 for bodies / 0.036 for traces, displacement is capped at 3.2 / 0.9 units. Traces keep their shape. |
| Springs | `uMouseStrength`, `uExplodeA`, `uExplodeB` use analytic critically damped springs (position + velocity). Settling times: explode in 450 ms, out 380 ms, converge 260 ms. No velocity discontinuity at start, end or reversal. |
| Handoff | Entering a component sets converge target 0 (260 ms) while explode rises (450 ms); the shader also multiplies converge by `(1 − rawExplode)`. The old slot retracts while the new one expands. |
| Title | Two title slots mirror the two explode slots. Starts are sampled from the hovered component's own cloud points and sorted with the glyph targets by (x, y); the arc is one uniform 0.8-unit height. Stagger is a left-to-right write-on in [0, 0.18] with a 0.32 window, so the text is formed by mid-explode. |
| Panel | Old panel fades out (opacity 180 ms) while the new one fades in; the new panel is positioned before the fade-in class is applied, so it never appears at a stale transform. Flat background + 1 px inset highlight replace the large blurred shadow/backdrop filter, which removed a software-raster first-paint stall. |
| Float | Board fill, traces and vias follow one two-wave travelling sheet (`0.18·sin(k1·xy − 0.90t) + 0.13·sin(k2·xy − 0.72t + 1.7)`, amplitude ±0.31, periods 6.98 s / 8.73 s). Components ride the sheet at their centroid plus one shared bob `0.8·sin(0.55t + index·1.9)`, so every point of a part moves identically. Float is applied before converge/explode; hit-testing stays on the static footprint. |
| Camera | Tilt is now 36 degrees from vertical (was 15.5), looking from the bottom edge toward the top. Full-board fit projects the four board corners through the tilted camera instead of shrinking a flat rect; intro zoom is 2.42 at 1600×1000. Focus bounds use `tan·d / cos(tilt)` for vertical panning, and touch drag converts vertical pixels through `cos(tilt)` as well. |
| Activation | Trace-light crests trigger per-component pulses. `uActivation[10]` drives +60% additive brightness, a strong warm copper tint and an +8% point-size pulse; hover/explode suppresses the glow via `(1 − rawExplode)`. MCU is the source and uses a subtler 1.2 s breath; other components attack in 80 ms and decay over 600 ms, restarting rather than summing on repeated arrivals. |
| Reduced motion | Every progress value (explode A/B, converge, smoothed mouse) snaps to its target; float time freezes, activation is zeroed; titles and panels still land in their final orderly state. |
| Per-frame | No geometry, DOM or vector allocation inside the render loop; slots, spring states, uniforms, panel candidates and guide groups are preallocated. |

## Point counts

Command: `npm run count-points`

```text
> pcb-cloud@0.1.0 count-points
> node scripts/count-points.mjs

[point-count] total=27,062 board=10,243 trace=1,952 component=7,953 pin=5,146 via=1,768
```

| Kind | Phase 2 | Phase 2b | Change |
|---|---:|---:|---:|
| total | 74,357 | **27,062** | −63.6% |
| board | 33,480 | 10,243 | −69.4% |
| trace | 11,830 | 1,952 | −83.5% |
| component | 24,635 | 7,953 | −67.7% |
| pin | 2,780 | 5,146 | +85.1% |
| via | 1,632 | 1,768 | +8.3% |

The lower total is intentional: positions are now on fixed grids and equal
spacing instead of random fills. The count rose slightly from the first Phase 2b
pass because component bodies gained vertical-face grids and the taller header
posts gained more wall rings; the pin count rose for the same reason. The main
cloud is 27,062 points, well under the ~150k budget; the two title slots add at
most 3,200 points each but are a separate `THREE.Points` object and are not
included in this count.

## Build

Command: `npm run build`

```text
> pcb-cloud@0.1.0 build
> vite build

vite v6.4.6 building for production...
transforming...
✓ 19 modules transformed.
dist/index.html                   1.60 kB │ gzip:   0.95 kB
dist/assets/index-BbQGz6Cp.css    8.86 kB │ gzip:   2.57 kB
dist/assets/index-B0ocyb_G.js   529.81 kB │ gzip: 141.27 kB
✓ built in 1.15s
```

No new dependencies, no git remote, no push. `src/data/board.js` component ids
and `src/data/content.json` (md5 `f6a2a0416826910e858cc2d8269c00aa`) are
unchanged.

## Motion model

The CPU advances each progress value with the analytic critically damped step

```text
x(t) = (x0 + (v0 + ω x0) t) e^(-ω t),   ω = 6.6 / settleTime
v(t) = (v0 - ω (v0 + ω x0) t) e^(-ω t)
```

so position and velocity are both continuous when a target changes. ω is
14.67 for explode-in (450 ms), 17.37 for explode-out (380 ms) and 25.38 for
converge (260 ms). Values snap only below 0.001 progress and 0.008/s velocity.

## Screenshots

All screenshots are headless Chrome (SwiftShader WebGL) captures of the
production build at DPR 1, written by `scripts/capture.mjs`.

| File | Viewport | Contents |
|---|---|---|
| `docs/phase2b-overview.png` | 1600×1000 | Post-intro default view at the 36° tilt: square FR4 grid, even perimeter, mitered double-line traces, uniform via rings, grid-sampled and rigidly floating components. |
| `docs/phase2b-tilt.png` | 1600×1000 | Closer power-stage view at 36°: the 5.2-unit inductor, 4.4-unit capacitors and 3.8-unit header show stacked rings, vertical faces and the rigid bob; this is the "3D reads clearly" shot. |
| `docs/phase2b-activation.png` | 1600×1000 | Trace-light activation frozen at three levels: power 0.95, cap bank 0.80 and MCU 0.16 (source breathing); the two destination parts are visibly warmer and brighter than their neighbours. |
| `docs/phase2b-explode-mid.png` | 1600×1000 | `mcu` frozen at 50% explode: the top-face grid is still readable as rows/columns, the centre has moved first and the rim is still travelling; the title is fully formed. |
| `docs/phase2b-explode-full.png` | 1600×1000 | `mcu` at full 1.6× explode, lifted by layer and faded to 40%; the grid shape and the "关于我" title remain legible. |
| `docs/phase2-mobile.png` | 390×844 | Mobile tap: tilt, float and the shortened panel still fit inside the viewport. |
| `docs/phase2-resume.png` | 1600×1000 | Resume mode unchanged and still complete. |

The mid/full shots use the read-only evidence hook
`window.__pcbCloud.interaction.debugSetProgress(slot, value)`; the tilt shot
uses `debugFocus()`; the activation shot uses `debugSetActivation([...])`.
These freeze a specific state for deterministic captures and are not used in
normal interaction.

## Smoothness measurement

Command: `npm run verify:smoothness`
(requires `npm run build`, `vite preview` on 4173, Chrome; no test dependency.)

The script dispatches mouse events for board positions and a document
`pointerleave` for the leave step (at the intro zoom every screen pixel still
maps onto the board plane), running
**enter → leave → converge-only → enter → switch A→B** while sampling
`uExplodeA`, `uExplodeB` and `uMouseStrength` once per displayed frame.
Full samples are in `docs/phase2b-smoothness.txt`.

Run result: **198 frames, median 16.80 ms (59.5 fps), 11 software-raster frame
hitches >34 ms (largest 83.3 ms), no long tasks; SMOOTHNESS PASS**. The
sampler also evaluates the float wave and the MCU bob on the CPU mirror every
frame, so the floating motion is included in the spike check.

| Signal | max per-frame Δ | max 60fps Δ | max velocity | max Δv/frame | max 2nd difference | boundary max Δv | interior max Δv | max/p99 |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| `uExplodeA` | 0.2542 | 0.1061 | 6.3673 | 3.4484 | 0.1654 | 3.3615 | 3.4484 | 1.3216 |
| `uExplodeB` | 0.1747 | 0.0886 | 5.3159 | 2.7346 | 0.1263 | 2.7346 | 1.1827 | 2.3121 |
| `uMouseStrength` | 0.2961 | 0.1544 | 9.2623 | 6.2425 | 0.2085 | 6.2425 | 5.0404 | 1.0014 |
| `floatBoard z` | 0.0063 | 0.0021 | 0.1251 | 0.0449 | 0.0042 | 0.0033 | 0.0449 | — |
| `floatMcu z` | 0.0230 | 0.0077 | 0.4621 | 0.0927 | 0.0153 | 0.0067 | 0.0927 | — |

The 60fps Δ column rescales the step to 16.7 ms so a slow software-raster
frame does not masquerade as a motion spike. The theoretical maximum Δv for one
60fps frame of the corresponding critically damped spring is 5.03 (explode) and
10.74 (converge); every observed boundary value is below it, and the largest
spring Δv / p99 ratio is 2.31. A discontinuity would appear as an outlier far
above p99 and above the spring bound.

The two float rows are sinusoids, not springs, so the max/p99 ratio is not
meaningful and is shown as "—". Their maximum per-frame delta is 0.0063 units on
the sheet and 0.0230 units on the MCU bob; the second difference is 0.0042 /
0.0153 units, i.e. smooth slow motion with no per-frame spike. The largest
float step at 60 fps is 0.0021 / 0.0077 units.

The switch sample shows the overlap directly (no jump at the start of the
reversal):

```text
t=4116.5  eA=0.965  eB=0.025  hoverA=mcu   hoverB=imu
t=4149.8  eA=0.784  eB=0.168
t=4166.5  eA=0.678  eB=0.256
t=4199.8  eA=0.482  eB=0.431
t=4233.1  eA=0.327  eB=0.582
```

Entering a component shows the converge→explode crossfade:

```text
t=600.0  eA=0.000  mS=1.000
t=633.3  eA=0.087  mS=0.792
t=649.9  eA=0.167  mS=0.639
t=666.6  eA=0.256  mS=0.496
t=749.9  eA=0.510  mS=0.205
```

## Floating sheet and rigid component bobs

The float is a function of board position and time only, so neighbouring grid
points move together and rows keep their shape:

```text
boardFloat(x, y, t) = 0.18·sin(0.105x + 0.042y − 0.90t)
                    + 0.13·sin(−0.061x + 0.118y − 0.72t + 1.7)
```

Amplitude is ±0.31 units; periods are 6.98 s and 8.73 s. Board fill, traces and
vias all use this same value, so traces stay attached to the sheet (their
constant z offset is preserved). Component points use
`boardFloat(centroid) + 0.8·sin(0.55t + index·1.9)` with the centroid stored in
the `aRigidX/Y` attributes: one shared offset for body, pins and header posts,
so a part never deforms. The bob period is about 11.4 s and its amplitude is
0.8 units. The title layer reads the same centroid uniforms and adds the same
offset to its start/target path.

Ordering is float first, then interaction: the vertex shader adds the float
before converge/explode, and the title shader adds it to the morphed position.
`uMotion = 0` multiplies the time by zero, so the whole sheet and all bobs
freeze. The pointer still raycasts the static z = 0 plane and the hover
hysteresis still uses the static footprint, so a moving surface can never move
a target under the cursor.

## Camera tilt and projected fit

`TILT` is 36 degrees from vertical (15.5 before), camera below the board in y
and above it in z, looking toward +y. Full-board fit no longer uses
`height·cos(tilt)`: it projects the four board corners through the tilted
camera and solves both NDC axes:

```text
view X = x, view Y = y·cos(tilt), depth = d + y·sin(tilt)
d >= |x| / (FIT·tan·aspect) − y·sin(tilt)
d >= |y|·cos(tilt) / (FIT·tan) − y·sin(tilt)
```

At 1600×1000 this gives `fullDistance = 202.26` and intro zoom 2.42 (clamped to
2.5); at 390×844 it gives 627.96 and 2.17. The vertical focus bound is
`tan·d / cos(tilt)`, because a screen pixel maps to more board-space y when the
board is tilted. Touch drag divides its vertical board delta by `cos(tilt)`,
and `visibleWidth` is refreshed every frame so a drag is 1:1 at any zoom.
Heights were raised modestly (power 5.2, cap bank 4.4, Jetson header 3.8, USB-C
3.0, SWD 2.8, CAN 2.6, MCU 1.8, LEDs 1.6, IMU/XTAL 1.1) and vertical faces now
carry their own point grid.

## Trace-light activation

The trace belt fragment now uses a crest-at-zero profile:

```text
wave = fract(aTraceDist·0.045 − uTime·speed + phase + 0.5)
crestDistance = min(wave, 1 − wave)
band = exp(−(crestDistance·6)²)
```

`min(wave, 1−wave)` keeps the band continuous across the wrap. The CPU mirrors
the same seed derivation as the shader (`seed = fract(index·0.618 + 0.11)`,
`speed = 0.55 + fract(seed·5.31)·0.35`, `phase = fract(seed·3.17 + 0.15)`) and
precomputes each trace's centre-line length and destination component index.

Every frame, for each trace:

```text
p = fract(length·0.045 − time·speed + phase + 0.5)
if (p > previous + 0.5) fire arrival on trace.target
previous = p
```

The belt phase decreases; wrapping from near 0 back to near 1 is the crest-at-0
arrival. An arrival sets that component's attack timer to 80 ms and preserves
its current level (restart, not sum). While the timer runs the level eases
toward 1; afterwards it decays as `exp(−dt/0.6)`. Values below 0.002 snap to 0.
The MCU is the source and is overwritten each frame with a subtler
`0.18·(0.5 + 0.5·sin(2πt/1.2))` breath. Components without a connected trace
stay at 0.

`uActivation[10]` is consumed with a constant-index loop (safe on GLSL ES 1.0)
in the vertex shader, which passes `vActivation = activation·(1 − rawExplode)`
so hover/explode suppresses the arrival glow. The fragment adds
`0.6·vActivation` brightness and mixes 75% toward the hot copper colour; the
vertex stage adds up to 8% point size. Reduced motion freezes time and zeroes
all activation levels.

## Interaction re-run

Command: `npm run verify:interactions`
Result: **24/24 checks passed**.

Covered: full-board start and closer intro framing; hover/panel persistence,
leave/close, re-hover and 16-sample edge stability; wheel zoom out/in; guide
click flight and open; Escape; keyboard Enter/Escape; real `target="_blank"`
links; edge pan; mobile tap open/close and viewport containment; pinch out/in;
reduced-motion intro skip, pixel-identical frames and hover panel; resume with
all 10 sections and 7 links.

## Known limitations

- There are exactly two hover slots. A third component entered within roughly
  300 ms of the previous switch reuses the lower-progress slot; the oldest
  retracting part is cut at a low progress (≤0.08) rather than given a third
  slot.
- Headless SwiftShader still shows occasional software-raster frame hitches
  when a new panel is first painted (11 frames >34 ms, largest 83.3 ms in the
  final run). The motion values remain continuous; on a hardware GPU the panel
  paint is far cheaper.
- Activation pulses are deterministic and periodic; the capture freezes three
  levels for evidence. In normal use the phase detector may miss one arrival if
  a frame were longer than a full belt period (never observed; the slowest belt
  is ~1.1 s per cycle and frames are clamped to 50 ms).
- Titles are sampled with the page-load aspect ratio and cached (existing
  Phase 2 behaviour).
- The FR4 fill is deliberately sparse (pitch 1.1) so it reads as a drafting
  grid behind the traces instead of noise.
- The two-slot title morph is cached per component; a title is built once and
  reused on later hovers.

## Files changed

- `src/pointCloud.js` — deterministic grid/ring/miter generator, vertical-face
  grids, height-scaled post rings, new `aHoverDelay` / `aLift` / `aRigidX/Y`
  attributes.
- `src/data/board.js` — modestly raised component heights for the 36° view.
- `src/float.js` — CPU mirror of the float wave and bob (evidence hooks + report
  reference).
- `src/camera.js` — 36° tilt, projected-corner fit, tilt-aware focus bounds and
  current visible width.
- `src/shaders/points.vert.glsl` — coherent float, activation uniform,
  two-slot explode, stagger, layer lift, smoothstep² converge, no positional
  jitter.
- `src/shaders/points.frag.glsl` — crest-at-zero trace belt, activation glow,
  calmer hover lift tint.
- `src/interaction.js` — two hover slots, critically damped springs, damped
  cursor, trace-arrival activation timing, tilt-aware touch pan, title/panel
  handoff, reduced-motion snap, evidence hooks.
- `src/titleLayer.js` — two slots, ordered start/target pairing, float-following
  title, write-on stagger, uniform arc, idle warm-up and transparent prewarm.
- `src/overlay.js` — panel positioned before fade-in and crossfade support.
- `src/styles.css` — panel fade/crossfade, cheaper flat panel paint.
- `src/main.js` — per-slot and activation uniforms, title time/warm/prewarm,
  evidence hooks.
- `scripts/capture.mjs` — overview, tilt, activation, explode and mobile shots.
- `scripts/verify-smoothness.mjs` — spring + float smoothness sampler.
- `package.json` — `verify:smoothness` script.
- `docs/phase2b-*.png`, `docs/phase2b-smoothness.txt`, this report.
