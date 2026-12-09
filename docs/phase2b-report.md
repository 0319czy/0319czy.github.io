# PCB point-cloud — Phase 2b evidence

Path: `/home/czy/硬件项目/pcb-cloud`
Status: Phase 2b complete. Geometry is deterministic and orderly; converge,
explode, title morph and panel handoff now use continuous-velocity springs and
two overlapping hover slots. All Phase 1/2 features still work.

## What changed

| Area | Change |
|---|---|
| FR4 fill | Random scatter replaced by an axis-aligned grid: pitch 1.1 board units, 0.8 margin, clipped to the outline, mounting holes (radius 4.9) and component footprints (+2.2). Every point sits at z = −0.02; no per-point z noise. |
| Outline / holes | Perimeter sampled at an even 0.62-unit pitch, corners shared exactly. Mounting holes use two uniform rings (r 3.55 / 4.35, 72 / 88 points). |
| Traces | Two exact parallel offsets (±0.33) built with mitered corners, then sampled at an even 0.42-unit pitch along each straight run. No lateral jitter, no random z. Corners keep their offset vertices exactly. |
| Vias | Outer and inner rings at uniform angular spacing (32 / 20 points, r 1.15 / 0.58). |
| Component bodies | Top faces sampled on a grid aligned to each component's axes (0.78 pitch, 0.62 edge pitch), top and bottom rims, four vertical corner lines. Cylinders are stacked wall rings at equal height steps (0.58) with equal angular spacing (0.55 unit of arc); caps are concentric rings. Header posts are pad ring + three wall rings + concentric cap at a true square pitch. |
| Pins | Leads at the data's uniform pitch, sampled at an even 0.4-unit step along their length; no random point placement. |
| Vertex shader | Positional z jitter removed. `aRand` now only reaches `vRand` for brightness/twinkle. `aHoverDelay` (0–0.45) and `aLift` (0–1) attributes were added. |
| Explode | Two hover slots A/B. Each point moves by `radial * 0.6 * localT` around its component centroid (uniform 1.6× footprint), lifts by `localT * (1 + 4.5 * aLift)` (layer/height, not random), and has no tangential term. Fade is `1 − 0.6 * rawExplode` (40% at full). |
| Stagger | `aHoverDelay = 0.45 * clamp(distanceToCentroid / maxRadius)` (centre first). Shader: `localT = smoothstep(aHoverDelay, aHoverDelay + 0.55, uExplodeA/B)`. |
| Converge | `uMouse` is a damped copy of the raw raycast point (80 ms). Falloff is `smoothstep(0, 15, d)^2`, pull is 0.2 for bodies / 0.036 for traces, displacement is capped at 3.2 / 0.9 units. Traces keep their shape. |
| Springs | `uMouseStrength`, `uExplodeA`, `uExplodeB` use analytic critically damped springs (position + velocity). Settling times: explode in 450 ms, out 380 ms, converge 260 ms. No velocity discontinuity at start, end or reversal. |
| Handoff | Entering a component sets converge target 0 (260 ms) while explode rises (450 ms); the shader also multiplies converge by `(1 − rawExplode)`. The old slot retracts while the new one expands. |
| Title | Two title slots mirror the two explode slots. Starts are sampled from the hovered component's own cloud points and sorted with the glyph targets by (x, y); the arc is one uniform 0.8-unit height. Stagger is a left-to-right write-on in [0, 0.18] with a 0.32 window, so the text is formed by mid-explode. |
| Panel | Old panel fades out (opacity 180 ms) while the new one fades in; the new panel is positioned before the fade-in class is applied, so it never appears at a stale transform. Flat background + 1 px inset highlight replace the large blurred shadow/backdrop filter, which removed a software-raster first-paint stall. |
| Reduced motion | Every progress value (explode A/B, converge, smoothed mouse) snaps to its target; titles and panels still land in their final orderly state. |
| Per-frame | No geometry, DOM or vector allocation inside the render loop; slots, spring states, uniforms, panel candidates and guide groups are preallocated. |

## Point counts

Command: `npm run count-points`

```text
> pcb-cloud@0.1.0 count-points
> node scripts/count-points.mjs

[point-count] total=24,370 board=10,243 trace=1,952 component=6,161 pin=4,246 via=1,768
```

| Kind | Phase 2 | Phase 2b | Change |
|---|---:|---:|---:|
| total | 74,357 | **24,370** | −67.2% |
| board | 33,480 | 10,243 | −69.4% |
| trace | 11,830 | 1,952 | −83.5% |
| component | 24,635 | 6,161 | −75.0% |
| pin | 2,780 | 4,246 | +52.7% |
| via | 1,632 | 1,768 | +8.3% |

The lower total is intentional: positions are now on fixed grids and equal
spacing instead of random fills. The pin count rose because header posts are
built from real rings instead of a random spray. The main cloud is 24,370
points, well under the ~150k budget; the two title slots add at most 3,200
points each but are a separate `THREE.Points` object and are not included in
this count.

## Build

Command: `npm run build`

```text
> pcb-cloud@0.1.0 build
> vite build

vite v6.4.6 building for production...
transforming...
✓ 18 modules transformed.
dist/index.html                   1.60 kB │ gzip:   0.95 kB
dist/assets/index-BbQGz6Cp.css    8.86 kB │ gzip:   2.57 kB
dist/assets/index-BxN-WzeD.js   523.67 kB │ gzip: 139.21 kB
✓ built in 1.10s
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
| `docs/phase2b-overview.png` | 1600×1000 | Post-intro view: square FR4 grid, even perimeter, mitered double-line traces, uniform via rings and grid-sampled components. |
| `docs/phase2b-explode-mid.png` | 1600×1000 | `mcu` frozen at 50% explode: the top-face grid is still readable as rows/columns, the centre has moved first and the rim is still travelling; the title is fully formed. |
| `docs/phase2b-explode-full.png` | 1600×1000 | `mcu` at full 1.6× explode, lifted by layer and faded to 40%; the grid shape and the "关于我" title remain legible. |

The mid/full shots use the read-only evidence hook
`window.__pcbCloud.interaction.debugSetProgress(slot, value)` to freeze a
specific progress for a deterministic capture; normal use is unchanged.

## Smoothness measurement

Command: `npm run verify:smoothness`
(requires `npm run build`, `vite preview` on 4173, Chrome; no test dependency.)

The script dispatches mouse events for board positions and a document
`pointerleave` for the leave step (at the intro zoom every screen pixel still
maps onto the board plane), running
**enter → leave → converge-only → enter → switch A→B** while sampling
`uExplodeA`, `uExplodeB` and `uMouseStrength` once per displayed frame.
Full samples are in `docs/phase2b-smoothness.txt`.

Run result: **245 frames, median 16.70 ms (59.9 fps), 2 software-raster frame
hitches >34 ms (largest 83.3 ms), no long tasks; SMOOTHNESS PASS**.

| Signal | max per-frame Δ | max 60fps Δ | max velocity | max Δv/frame | max 2nd difference | boundary max Δv | interior max Δv | max/p99 |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| `uExplodeA` | 0.2143 | 0.1035 | 6.2121 | 2.7432 | 0.1286 | 2.7432 | 2.7432 | 1.0031 |
| `uExplodeB` | 0.1695 | 0.0893 | 5.3594 | 2.1578 | 0.1084 | 2.1578 | 0.8877 | 1.5523 |
| `uMouseStrength` | 0.2949 | 0.1544 | 9.2623 | 4.7694 | 0.2275 | 4.7694 | 3.6933 | 1.1010 |

The 60fps Δ column rescales the step to 16.7 ms so a slow software-raster
frame does not masquerade as a motion spike. The theoretical maximum Δv for one
60fps frame of the corresponding critically damped spring is 5.03 (explode) and
10.74 (converge); every observed boundary value is below it, and the largest
Δv / p99 ratio is 1.55. A discontinuity would appear as an outlier far above
p99 and above the spring bound.

The switch sample shows the overlap directly (no jump at the start of the
reversal):

```text
t=4083.1  eA=1.000  eB=0.000  hoverA=mcu   hoverB=-
t=4099.8  eA=0.965  eB=0.025  hoverA=mcu   hoverB=imu
t=4116.4  eA=0.885  eB=0.087
t=4149.8  eA=0.678  eB=0.256
t=4199.8  eA=0.399  eB=0.510
t=4249.8  eA=0.215  eB=0.701
```

Entering a component shows the converge→explode crossfade:

```text
t=599.9  eA=0.025  mS=0.932
t=633.2  eA=0.168  mS=0.638
t=666.6  eA=0.346  mS=0.375
t=683.3  eA=0.431  mS=0.279
```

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
- Headless SwiftShader still shows 1–2 software-raster frame hitches when a
  new panel is first painted (83 ms max in this run). The motion values remain
  continuous; on a hardware GPU the panel paint is far cheaper.
- Titles are sampled with the page-load aspect ratio and cached (existing
  Phase 2 behaviour).
- The FR4 fill is deliberately sparse (pitch 1.1) so it reads as a drafting
  grid behind the traces instead of noise.
- The two-slot title morph is cached per component; a title is built once and
  reused on later hovers.

## Files changed

- `src/pointCloud.js` — deterministic grid/ring/miter generator, new
  `aHoverDelay` / `aLift` attributes.
- `src/shaders/points.vert.glsl` — two-slot explode, stagger, layer lift,
  smoothstep² converge, no positional jitter.
- `src/shaders/points.frag.glsl` — calmer hover lift tint.
- `src/interaction.js` — two hover slots, critically damped springs, damped
  cursor, title/panel handoff, reduced-motion snap, evidence hooks.
- `src/titleLayer.js` — two slots, ordered start/target pairing, write-on
  stagger, uniform arc, idle warm-up and transparent prewarm draw.
- `src/overlay.js` — panel positioned before fade-in and crossfade support.
- `src/styles.css` — panel fade/crossfade, cheaper flat panel paint.
- `src/main.js` — per-slot uniforms, title warm/prewarm, evidence hooks.
- `scripts/capture.mjs` — Phase 2b screenshots.
- `scripts/verify-smoothness.mjs` — new headless smoothness sampler.
- `package.json` — `verify:smoothness` script.
- `docs/phase2b-*.png`, `docs/phase2b-smoothness.txt`, this report.
