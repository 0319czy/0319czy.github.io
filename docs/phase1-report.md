# PCB point-cloud — Phase 1 evidence

Path: `/home/czy/硬件项目/pcb-cloud`
Status: Phase 1 complete; Phase 2 hooks are declared and left as no-ops.

## File tree (excluding `node_modules`; `dist` was removed after validation)

```text
/home/czy/硬件项目/pcb-cloud
├── .gitignore
├── docs/
│   ├── phase1.png
│   └── phase1-report.md
├── index.html
├── package-lock.json
├── package.json
├── scripts/
│   └── count-points.mjs
├── src/
│   ├── camera.js
│   ├── data/
│   │   └── board.js
│   ├── main.js
│   ├── palette.js
│   ├── pointCloud.js
│   └── shaders/
│       ├── points.frag.glsl
│       └── points.vert.glsl
└── vite.config.js
```

## Build

Command: `npm run build`

```text
> pcb-cloud@0.1.0 build
> vite build

vite v6.4.6 building for production...
transforming...
✓ 12 modules transformed.
rendering chunks...
computing gzip size...
dist/index.html                  1.07 kB │ gzip:   0.63 kB
dist/assets/index-YJsWziVH.js  488.00 kB │ gzip: 124.91 kB
✓ built in 721ms
```

## Point count

Command: `npm run count-points`

```text
[point-count] total=95,513 board=63,480 trace=2,986 component=24,635 pin=2,780 via=1,632
```

The browser logs the same total on startup:
`[pcb-cloud] generated 95,513 points`.

## Shader structure

One `THREE.ShaderMaterial` renders the whole cloud. The vertex shader applies a
tiny height jitter from `aRand` (scaled by `uMotion`), attenuates `gl_PointSize`
by view depth, and forwards `aComponent`, `aKind`, `aTraceDist`, `aTraceSeed`,
`aRand`, board-plane position and depth. The fragment shader draws a texture-free
round halo/core sprite; `aKind` selects the palette branch: dim copper FR4 fill,
copper-orange traces, warm-white component bodies, ivory pins and teal vias. On
traces, `fract(aTraceDist * 0.045 - uTime * speed + seedPhase)` produces a smooth
outward-moving belt (per-trace seed changes speed and phase) on top of a slow
breathing base. The radar uses `ahead = mod(uRadarAngle - atan(y, x), TAU)` with
an exponential trailing decay, so points just passed by the sweep flash cyan and
fade over roughly a second. Twinkle is a small `aRand`-driven sine on brightness.
Output goes through ACES tone mapping and the sRGB output transform.

Phase 2 TODOs are in `src/shaders/points.vert.glsl` at the clearly marked
`converge` and `explode` blocks before the model transform. `uMouse`,
`uMouseStrength`, `uHoverComponent` and `uExplode` are declared and wired through
`src/main.js`; the pointer already raycasts the z = 0 plane on `pointermove`.
The camera state in `src/camera.js` exposes `setCameraFocus` / `panCamera`,
clamps focus to the board bounds, and damps both position and focus.

## Screenshot

- `/home/czy/硬件项目/pcb-cloud/docs/phase1.png` — 1600 × 1000 headless Chrome capture of
  the production build. Board occupies about 81% of viewport width and 82% of
  height at this aspect.

## Other checks

- Browser console: only the point-count info line; no page errors or shader errors.
- `prefers-reduced-motion`: captures at virtual time 6 s and 8 s are pixel-identical
  (no sweep, no trace belt, no twinkle).
- DPR 2 capture and a 1200 × 750 resized capture both render correctly.
- Layout data contains the exact ids `mcu`, `power`, `capbank`, `jetson`, `can`,
  `usb`, `swd`, `imu`, `xtal`, `leds`; `jetson` is a 40-post 2×20 header and `swd`
  is a 10-post 2×5 header.
- 9 traces from `mcu` plus `power -> capbank`; interior bends carry via rings.

## Path note

The coordinator moved this project to `/home/czy/硬件项目/pcb-cloud` during the
task and updated the edit boundary. All final source, build output, screenshot
and this report are at that path; the obsolete copy at the old path was removed.
