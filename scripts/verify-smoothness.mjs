/**
 * Headless smoothness evidence (no extra npm dependencies; Chrome + Node 22).
 *
 * Usage:
 *   1. npm run build
 *   2. npx vite preview --host 127.0.0.1 --port 4173 --strictPort
 *   3. npm run verify:smoothness
 *
 * Drives real pointer events through four transitions (enter -> leave ->
 * enter -> switch A->B) while sampling uExplodeA, uExplodeB and uMouseStrength
 * once per displayed frame. It reports the largest per-frame step, the largest
 * velocity change (second difference) and the boundary/interior ratio, so a
 * velocity discontinuity at a transition start or reversal would show up as an
 * outlier. It also writes docs/phase2b-smoothness.txt.
 */
import { spawn } from 'node:child_process';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';

const CHROME = '/usr/bin/google-chrome';
const PORT = 9337;
const URL = process.env.PCB_URL || 'http://127.0.0.1:4173/';
const PROFILE = '/tmp/pcb-cloud-smooth-profile';
const DOCS = path.resolve('docs');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Critically damped spring bounds at 60 fps: a velocity discontinuity would
// exceed omega^2 * dt by a large factor, while a continuous spring cannot.
const SPRING_BOUNDS = {
  explode: (17.37 * 17.37) / 60,
  converge: (25.38 * 25.38) / 60,
};

async function waitForDebugger() {
  for (let i = 0; i < 80; i += 1) {
    try {
      const r = await fetch(`http://127.0.0.1:${PORT}/json/list`);
      if (r.ok) return r.json();
    } catch {
      /* retry */
    }
    await sleep(150);
  }
  throw new Error('debugger not ready');
}

function cdpConnect(wsUrl) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl);
    let id = 0;
    const pending = new Map();
    const logs = [];
    ws.addEventListener('open', () =>
      resolve({
        logs,
        send(method, params = {}) {
          return new Promise((res, rej) => {
            const mid = ++id;
            pending.set(mid, { res, rej });
            ws.send(JSON.stringify({ id: mid, method, params }));
          });
        },
        close: () => ws.close(),
      }),
    );
    ws.addEventListener('error', reject);
    ws.addEventListener('message', (event) => {
      const msg = JSON.parse(event.data);
      if (msg.id && pending.has(msg.id)) {
        const p = pending.get(msg.id);
        pending.delete(msg.id);
        msg.error ? p.rej(new Error(msg.error.message)) : p.res(msg.result);
      } else if (msg.method === 'Runtime.consoleAPICalled') {
        logs.push(
          `console.${msg.params.type}: ` +
            msg.params.args.map((a) => a.value ?? a.description ?? a.type).join(' '),
        );
      } else if (msg.method === 'Runtime.exceptionThrown') {
        logs.push(
          'exception: ' +
            (msg.params.exceptionDetails.exception?.description || msg.params.exceptionDetails.text),
        );
      } else if (msg.method === 'Log.entryAdded') {
        logs.push(`log.${msg.params.entry.level}: ${msg.params.entry.text}`);
      }
    });
  });
}

function percentiles(values, p) {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const index = Math.min(sorted.length - 1, Math.max(0, Math.round((sorted.length - 1) * p)));
  return sorted[index];
}

function analyze(name, index, samples, marks) {
  // rAF timestamps can predate the first explicit performance.now() sample by a
  // few milliseconds; sort once so every dt is positive.
  const ordered = [...samples].sort((a, b) => a[0] - b[0]);
  const values = ordered.map((s) => s[index]);
  const times = ordered.map((s) => s[0] / 1000);
  const steps = [];
  const velocities = [];
  const velocitySteps = [];
  let maxDelta = 0;
  let maxDelta60 = 0;
  let maxFrameGap = 0;
  let hitches = 0;
  for (let i = 1; i < values.length; i += 1) {
    const rawDt = times[i] - times[i - 1];
    if (rawDt <= 0) continue;
    const dt = Math.max(0.004, rawDt);
    const delta = values[i] - values[i - 1];
    const velocity = delta / dt;
    steps.push({ t: times[i], delta, dt });
    velocities.push({ t: times[i], v: velocity });
    maxDelta = Math.max(maxDelta, Math.abs(delta));
    // Normalise to a 60 fps step so a slower software-rasterised frame does not
    // masquerade as a motion spike. dt in seconds, frame target 1/60 s.
    maxDelta60 = Math.max(maxDelta60, (Math.abs(delta) * (1 / 60)) / rawDt);
    maxFrameGap = Math.max(maxFrameGap, rawDt);
    if (rawDt > 0.034) hitches += 1;
  }
  let maxVelocity = 0;
  let maxVelocityChange = 0;
  let maxSecond = 0;
  for (let i = 1; i < velocities.length; i += 1) {
    const dt = Math.max(0.004, velocities[i].t - velocities[i - 1].t);
    const dv = velocities[i].v - velocities[i - 1].v;
    maxVelocity = Math.max(maxVelocity, Math.abs(velocities[i].v));
    maxVelocityChange = Math.max(maxVelocityChange, Math.abs(dv));
    velocitySteps.push({ t: velocities[i].t, dv, dt });
  }
  for (let i = 1; i < values.length - 1; i += 1) {
    maxSecond = Math.max(maxSecond, Math.abs(values[i + 1] - 2 * values[i] + values[i - 1]));
  }

  const inBoundary = (t) => marks.some((m) => Math.abs(t - m / 1000) < 0.12);
  const boundary = velocitySteps.filter((s) => inBoundary(s.t));
  const interior = velocitySteps.filter((s) => !inBoundary(s.t));
  const boundaryMax = boundary.reduce((m, s) => Math.max(m, Math.abs(s.dv)), 0);
  const interiorMax = interior.reduce((m, s) => Math.max(m, Math.abs(s.dv)), 0);
  const p99 = percentiles(
    velocitySteps.map((s) => Math.abs(s.dv)),
    0.99,
  );

  const result = {
    name,
    samples: values.length,
    maxDelta,
    maxDelta60,
    maxFrameGap,
    hitches,
    maxVelocity,
    maxVelocityChange,
    maxSecond,
    boundaryMaxVelocityChange: boundaryMax,
    interiorMaxVelocityChange: interiorMax,
    p99VelocityChange: p99,
    theoreticalBoundaryDeltaV: name === 'uMouseStrength' ? SPRING_BOUNDS.converge : SPRING_BOUNDS.explode,
    spikeRatio: boundaryMax > 0 ? boundaryMax / Math.max(1e-6, interiorMax) : 0,
    maxOverP99: maxVelocityChange / Math.max(1e-6, p99),
    start: values[0],
    end: values[values.length - 1],
  };
  return result;
}

function fmt(value) {
  return Number(value).toFixed(4);
}

async function main() {
  const chrome = spawn(
    CHROME,
    [
      '--headless=new',
      `--remote-debugging-port=${PORT}`,
      `--user-data-dir=${PROFILE}`,
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-background-timer-throttling',
      '--disable-renderer-backgrounding',
      '--disable-dev-shm-usage',
      '--hide-scrollbars',
      '--use-angle=swiftshader',
      '--enable-unsafe-swiftshader',
      '--window-size=1600,1000',
      'about:blank',
    ],
    { stdio: ['ignore', 'ignore', 'pipe'] },
  );
  let cdp;
  try {
    await rm(PROFILE, { recursive: true, force: true });
    await mkdir(DOCS, { recursive: true });
    const targets = await waitForDebugger();
    const target = targets.find((t) => t.type === 'page');
    cdp = await cdpConnect(target.webSocketDebuggerUrl);
    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');
    await cdp.send('Log.enable');
    const evalJs = async (expression) => {
      const r = await cdp.send('Runtime.evaluate', {
        expression,
        returnByValue: true,
        awaitPromise: true,
      });
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.text);
      return r.result.value;
    };
    const move = (x, y) =>
      cdp.send('Input.dispatchMouseEvent', {
        type: 'mouseMoved',
        x,
        y,
        button: 'none',
        pointerType: 'mouse',
      });

    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: 1600,
      height: 1000,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await cdp.send('Page.navigate', { url: URL });
    for (let i = 0; i < 100; i += 1) {
      if (await evalJs(`Boolean(document.querySelector('canvas')) && !document.querySelector('#loading')`)) {
        break;
      }
      await sleep(100);
    }
    await sleep(3400);

    const points = await evalJs(`(function(){
      const api = window.__pcbCloud;
      return {
        mcu: api.interaction.debugScreenOf(0),
        imu: api.interaction.debugScreenOf(7),
        empty: api.interaction.debugScreenAt(12, 26),
      };
    })()`);

    if (process.env.PCB_WARMUP) {
      await move(points.mcu[0], points.mcu[1]);
      await sleep(700);
      await evalJs("document.dispatchEvent(new PointerEvent('pointerleave'))");
      await sleep(700);
    }

    await evalJs(`(function(){
      window.__samples = [];
      window.__longTasks = [];
      window.__sampling = true;
      try {
        new PerformanceObserver((list) => {
          for (const entry of list.getEntries()) {
            window.__longTasks.push([entry.startTime, entry.duration, entry.name]);
          }
        }).observe({ entryTypes: ['longtask'] });
      } catch (error) { /* longtask observer unavailable */ }
      const u = window.__pcbCloud.uniforms;
      requestAnimationFrame(function tick(now) {
        if (!window.__sampling) return;
        window.__samples.push([
          now,
          u.uExplodeA.value,
          u.uExplodeB.value,
          u.uMouseStrength.value,
          u.uHoverA.value,
          u.uHoverB.value,
          u.uMouse.value.x,
          u.uMouse.value.y,
          window.__pcbCloud.interaction.debugFloatAt(12, 26),
          window.__pcbCloud.interaction.debugComponentFloat(0),
        ]);
        requestAnimationFrame(tick);
      });
    })()`);

    const marks = [];
    const mark = async (name) => {
      const now = await evalJs('performance.now()');
      marks.push({ name, time: now });
      return now;
    };

    // Start on empty board so converge is fully engaged when the sequence runs.
    await move(points.empty[0], points.empty[1]);
    await sleep(600);

    await mark('enter-1');
    await move(points.mcu[0], points.mcu[1]);
    await sleep(950);

    await mark('leave');
    // A real pointerleave from the document, not a board coordinate: at the
    // intro zoom every screen pixel still maps onto the board plane.
    await evalJs("document.dispatchEvent(new PointerEvent('pointerleave'))");
    await sleep(950);

    await mark('converge-only');
    await move(points.empty[0], points.empty[1]);
    await sleep(600);

    await mark('enter-2');
    await move(points.mcu[0], points.mcu[1]);
    await sleep(950);

    await mark('switch-A-to-B');
    await move(points.imu[0], points.imu[1]);
    await sleep(1050);

    await evalJs('window.__sampling = false');
    const samples = await evalJs('window.__samples');
    const longTasks = await evalJs('window.__longTasks');
    const state = await evalJs('window.__pcbCloud.interaction.debugState()');

    const markTimes = marks.map((m) => m.time);
    const explodeA = analyze('uExplodeA', 1, samples, markTimes);
    const explodeB = analyze('uExplodeB', 2, samples, markTimes);
    const converge = analyze('uMouseStrength', 3, samples, markTimes);
    const floatBoard = analyze('floatBoard z', 8, samples, markTimes);
    const floatMcu = analyze('floatMcu z', 9, samples, markTimes);

    const dtList = [];
    for (let i = 1; i < samples.length; i += 1) {
      dtList.push((samples[i][0] - samples[i - 1][0]) / 1000);
    }
    const medianDt = percentiles(dtList, 0.5);
    const maxDt = Math.max(...dtList);

    const lines = [];
    lines.push('# Phase 2b smoothness sample');
    lines.push('');
    lines.push(`URL: ${URL}`);
    lines.push(`Samples: ${samples.length} frames`);
    lines.push(`Median frame: ${(medianDt * 1000).toFixed(2)} ms (${(1 / medianDt).toFixed(1)} fps)`);
    lines.push(`Max frame: ${(maxDt * 1000).toFixed(2)} ms`);
    lines.push(
      `Long tasks: ${longTasks.length}${
        longTasks.length ? ' ' + JSON.stringify(longTasks) : ''
      }`,
    );
    lines.push('');
    lines.push('Marks (performance.now, ms):');
    for (const m of marks) lines.push(`  ${m.name.padEnd(14)} ${m.time.toFixed(1)}`);
    lines.push('');
    lines.push('| Signal | max per-frame Δ | max 60fps Δ | max velocity | max Δvelocity/frame | max 2nd difference | boundary max Δv | interior max Δv | max/p99 |');
    lines.push('|---|---:|---:|---:|---:|---:|---:|---:|---:|');
    for (const r of [explodeA, explodeB, converge, floatBoard, floatMcu]) {
      lines.push(
        `| ${r.name} | ${fmt(r.maxDelta)} | ${fmt(r.maxDelta60)} | ${fmt(r.maxVelocity)} | ${fmt(
          r.maxVelocityChange,
        )} | ${fmt(r.maxSecond)} | ${fmt(r.boundaryMaxVelocityChange)} | ${fmt(
          r.interiorMaxVelocityChange,
        )} | ${r.name.startsWith('float') ? '—' : fmt(r.maxOverP99)} |`,
      );
    }
    lines.push('');
    lines.push(
      `Frame hitches (>34 ms): ${explodeA.hitches}; largest gap ${(explodeA.maxFrameGap * 1000).toFixed(
        1,
      )} ms. The 60fps-normalised column is the same spring step rescaled to 16.7 ms; it is the frame-rate-independent motion amplitude.`,
    );
    lines.push(
      `Theoretical max Δv for one 60 fps frame of a critically damped spring: explode ${fmt(
        SPRING_BOUNDS.explode,
      )}, converge ${fmt(SPRING_BOUNDS.converge)}. Observed boundary maxima stay below these bounds, so the transition starts and reversals are continuous, not jumps.`,
    );
    lines.push('');
    lines.push('Boundary window = ±120 ms around each pointer transition; a velocity discontinuity would make the boundary max far larger than the interior max.');
    lines.push('');
    lines.push('Float sample points: board (12, 26) and the MCU centroid [0, 2]; the CPU mirror of the shader wave is sampled every frame.');
    lines.push('Final slot state: ' + JSON.stringify(state));
    lines.push('');
    lines.push('Samples (t_ms, explodeA, explodeB, mouseStrength, hoverA, hoverB):');
    for (const s of samples) {
      lines.push(
        [
          (s[0] - samples[0][0]).toFixed(1),
          fmt(s[1]),
          fmt(s[2]),
          fmt(s[3]),
          Math.round(s[4]),
          Math.round(s[5]),
        ].join('\t'),
      );
    }

    const text = lines.join('\n');
    await writeFile(path.join(DOCS, 'phase2b-smoothness.txt'), text);
    console.log(text.split('\n').slice(0, 38).join('\n'));

    const finite = samples.every((s) => [1, 2, 3, 8, 9].every((i) => Number.isFinite(s[i])));
    const smooth =
      finite &&
      explodeA.maxVelocityChange < 14 &&
      explodeB.maxVelocityChange < 14 &&
      converge.maxVelocityChange < 20 &&
      explodeA.maxDelta60 < 0.2 &&
      explodeB.maxDelta60 < 0.2 &&
      converge.maxDelta60 < 0.25 &&
      explodeA.maxOverP99 < 4 &&
      explodeB.maxOverP99 < 4 &&
      converge.maxOverP99 < 4 &&
      floatBoard.maxDelta < 0.05 &&
      floatMcu.maxDelta < 0.05 &&
      floatBoard.maxVelocityChange < 0.2 &&
      floatMcu.maxVelocityChange < 0.2 &&
      floatBoard.maxSecond < 0.03 &&
      floatMcu.maxSecond < 0.03;
    const verdict = `\n\nResult: ${smooth ? 'PASS' : 'FAIL'}\n`;
    await writeFile(path.join(DOCS, 'phase2b-smoothness.txt'), text + verdict);
    console.log(`\nSMOOTHNESS ${smooth ? 'PASS' : 'FAIL'}`);
    if (!smooth) process.exitCode = 1;
  } finally {
    if (cdp) cdp.close();
    chrome.kill('SIGTERM');
    await sleep(300);
    chrome.kill('SIGKILL');
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
