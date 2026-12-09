# PCB point-cloud — Phase 2 evidence

Path: `/home/czy/硬件项目/pcb-cloud`
Status: Phase 2 complete; Phase 1 visual direction kept, interaction layer added.

## What changed

| Area | Change |
|---|---|
| Density | Trace sampling 2x along length × 2 parallel offsets (≈4x trace points); FR4 fill 60,000 → 30,000 points; fill brightness in the fragment shader `0.70+0.18r` → `0.27+0.10r` |
| Camera | Full-board start → 1.2 s ease to a 57.5%-board-width view centred on `mcu`; wheel/trackpad zoom in `[1, 2.5]`, damped; reduced motion snaps to the closer view |
| Converge | Vertex-shader pull toward `uMouse` (smooth 13-unit falloff, traces use ~1/3 the offset), `uMouseStrength` eased to the pointer with τ ≈ 200 ms |
| Hover | CPU AABB hit-test with 2.2-unit enter / 5.4-unit exit padding; `uExplode` eased over ~350 ms; shader scatters the hovered part radially + up and fades it; converge is suppressed for hovered points |
| Title | One extra `THREE.Points` layer; titles rasterised from `content.json` with the requested CJK stack, sampled to ≤3,200 points, cached per component, morphed from the component centre to a camera-facing glyph plane |
| Detail panel | One pre-built panel per component (subtitle, bullets, tags, real `target="_blank"` links); projected next to the part, clamped, placed on the side with no footprint overlap; survives pointer travel into the panel |
| Edge pan | 8% edge zone, linear speed ramp, smoothed velocity, `panCamera` + board/zoom-aware clamping; off over panel/guides, on pointer leave and on touch |
| Edge guides | One button per component created once; packed along the nearest viewport edge with arrow + title, hidden when on-screen; click flies via `setCameraFocus` and opens the hover state |
| Touch | One-finger drag pans, pinch zooms, tap opens a locked component view, tap empty closes |
| Keyboard | Hidden list of 10 buttons (becomes visible on focus); Enter/Space flies + opens, Esc closes; Esc also exits resume |
| Resume | Fixed “简历模式” pill toggles a plain, scrollable HTML resume built from all 10 `content.json` sections, with two ways back |

Component ids are unchanged: `mcu, power, capbank, jetson, can, usb, swd, imu, xtal, leds`.
`src/data/content.json` is a byte-for-byte copy of the read-only aux file
(`md5 f6a2a0416826910e858cc2d8269c00aa`); the aux folder was not modified.

## Point counts

Command: `npm run count-points`

```text
[point-count] total=74,357 board=33,480 trace=11,830 component=24,635 pin=2,780 via=1,632
```

| Kind | Phase 1 | Phase 2 | Change |
|---|---:|---:|---:|
| total | 95,513 | 74,357 | −22.2% |
| board | 63,480 | 33,480 | −47.3% (fill 60,000 → 30,000) |
| trace | 2,986 | 11,830 | **3.96x** |
| component | 24,635 | 24,635 | unchanged |
| pin | 2,780 | 2,780 | unchanged |
| via | 1,632 | 1,632 | unchanged |

Traces are now 15.9% of the cloud (Phase 1: 3.1%), so the light belt reads as the
centre of the image while the FR4 fill stays a quiet backdrop. Total remains
well under the ~150k budget.

## Build

Command: `npm run build`

```text
> pcb-cloud@0.1.0 build
> vite build

vite v6.4.6 building for production...
✓ 18 modules transformed.
dist/index.html                   1.60 kB │ gzip:   0.95 kB
dist/assets/index-BAupS6Rl.css    8.88 kB │ gzip:   2.59 kB
dist/assets/index-D6_rUOwL.js   516.57 kB │ gzip: 136.93 kB
✓ built in 1.04s
```

No new dependencies: `three` and `vite` only. No git remote was added and
nothing was pushed.

## Camera framing

- `fitDistance()` keeps the Phase 1 full-board fit; `zoom = fullDistance / distance`.
- `introZoomFor(aspect)` computes the zoom that leaves **57.5% of the board width**
  visible (≈2.10x at 1600×1000 and ≈2.07x at 390×844), clamped to `[1, 2.5]`.
- The intro waits 1,200 ms and then eases through the normal damped camera path;
  wheel input cancels the pending intro rather than jumping.
- Wheel/trackpad uses `exp(-deltaY * 0.0014)` on the target zoom, so feedback is
  multiplicative and clamped. Pinch uses the same `setCameraZoom` path.
- Focus bounds are recomputed from the visible extent at the target zoom, so the
  full-board view cannot pan into empty space while the closer views can reach
  the board rim.
- `prefers-reduced-motion` uses `snapCamera()` to land on the closer view with no
  intro animation; ambient shader motion (`uMotion`) is already frozen.

## Hover hysteresis

`refreshMouseHover()` raycasts the pointer onto the z = 0 board plane and compares
that point with each component's padded footprint from `board.js`:

- No component open → a hit requires the point to be within **2.2 units** of a
  footprint (`ENTER_PAD`).
- A component is open → it is kept until the point is more than **5.4 units** away
  (`EXIT_PAD`); only then can another footprint capture the pointer.
- The wider exit pad plus the 220 ms panel-close grace period prevents flicker at
  edges and lets the pointer cross the gutter into the detail panel. While the
  pointer is inside the panel, the close timer is cancelled.

A component manually closed with ×/Esc is remembered as “dismissed” until the
pointer actually leaves its exit pad, so it does not immediately re-open.

## Converge / explode handoff

`uMouseStrength` and `uExplode` are eased on the CPU every frame (exponential
approach, never stepped):

- converge target is 1 only when the pointer is over the board, not over any
  component, panel or guide → τ ≈ 200 ms;
- hover sets `uHoverComponent`, stores `uHoverCentroid` and eases `uExplode` to 1
  (≈350 ms to settle); leaving eases it back to 0;
- `uHoverComponent` is reset to −1 only after the eased explode value reaches
  ~0.008, so points retract instead of snapping;
- the vertex shader multiplies converge by `(1 - hovered)` and uses a 1/3-offset
  factor for traces, so the two effects never compete and trace continuity is
  preserved.

## Evidence

All images are headless Chrome (SwiftShader WebGL) captures of the production
build, `scripts/capture.mjs`, DPR 1.

| File | Viewport | Contents |
|---|---|---|
| `docs/phase2-overview.png` | 1600×1000 | Post-intro default view, 57.5% of board width, 7 edge guides visible (e.g. 荣誉奖项 top, 轮式倒立摆 right, 哨兵机器人 bottom-left) |
| `docs/phase2-hover.png` | 1600×1000 | `mcu` hovered: scattered/faded component points, “关于我” point-cloud title above it, detail panel at `[981, 301, 362, 324]` clear of the footprint |
| `docs/phase2-mobile.png` | 390×844 | Tap on `mcu`; title + panel open at `[14, 463, 362, 271]`, entirely inside the viewport and below the component |
| `docs/phase2-resume.png` | 1600×1000 | “简历模式” plain HTML resume, all 10 sections in the DOM, scrollable, with the fixed 返回板卡 button |

Console/harness output during capture contains only the expected info line
(`[pcb-cloud] generated 74,357 points`); there are no page errors, shader errors
or failed requests. The favicon is an inline SVG data URI, so `/favicon.ico` is
not requested.

## Interaction verification

Command: `npm run verify:interactions` (requires `npm run build`, `vite preview`
on port 4173 and Chrome; no npm test dependency).

Result: **24/24 checks passed**, including:

- full-board start, closer intro framing and guides appearing after the intro;
- hover opens the panel, panel persists while the pointer is on it, closes after
  leaving both, reopens on re-hover, and is stable across 16 samples at the pad edge;
- wheel zoom out to full board (all guides hidden) and back in;
- guide click opens the correct component and flies there;
- keyboard Enter opens `usb`, its two links are real `target="_blank"` anchors,
  and Escape closes;
- edge pan changes the view;
- mobile tap opens `mcu`, the panel stays inside 390×844, tap empty closes;
- pinch zooms out to the full board and back in;
- reduced motion skips the intro, produces pixel-identical frames 1.2 s apart,
  and still opens a hover panel;
- resume contains all 10 sections and 7 links.

## Known limitations

- Titles are sampled with the page-load aspect ratio and cached. If the phone is
  rotated after a title has already been sampled, that title keeps its original
  size until reload; a fresh load (and every screenshot here) is correct.
- Edge guides intentionally pack along the nearest edge instead of sitting at the
  exact clamped projection, so dense off-screen sets queue up without overlapping;
  a guide may be up to about one label width away from its ideal point.
- On very short viewports (below roughly 420 px height) the four panel placements
  may all conflict; the panel then takes the least-overlap side. The normal
  390×844 and 1600×1000 cases are clean.
- The point-cloud title is a raster sample (≈1–3k points), so glyph edges are
  slightly dotty at very small sizes; the HTML panel and resume carry the same
  text at full fidelity.
- The 3D cloud is inherently visual; all content remains reachable through the
  keyboard list, the detail panels and the resume view.

## Per-frame hygiene

Projection and raycast helpers reuse module-scope `Vector2`/`Vector3`, `Plane`,
`Raycaster` and typed arrays. Guide and panel transforms are written only when
their rounded position changes; guide packing reuses four preallocated group
arrays. No geometry or DOM is created inside `requestAnimationFrame`.
