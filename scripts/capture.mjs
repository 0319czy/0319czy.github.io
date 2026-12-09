/**
 * Headless Chrome evidence capture (no extra npm dependencies).
 *
 * Usage:
 *   1. npm run build
 *   2. npx vite preview --host 127.0.0.1 --port 4173 --strictPort
 *   3. node scripts/capture.mjs
 *
 * Writes docs/phase2b-overview.png, phase2b-tilt.png, phase2b-activation.png,
 * phase2b-explode-mid.png, phase2b-explode-full.png, phase2-mobile.png and
 * phase2-resume.png, and prints
 * browser console/exception output so shader or runtime problems are visible in
 * CI logs. The explode shots freeze the hover slot at 0.5 / 1.0 so the wave is
 * reproducible in headless captures.
 */
import { spawn } from 'node:child_process';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';

const CHROME = '/usr/bin/google-chrome';
const PORT = 9335;
const URL = process.env.PCB_URL || 'http://127.0.0.1:4173/';
const PROFILE = '/tmp/pcb-cloud-capture-profile';
const DOCS = path.resolve('docs');

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function waitForDebugger() {
  for (let i = 0; i < 80; i += 1) {
    try {
      const response = await fetch(`http://127.0.0.1:${PORT}/json/list`);
      if (response.ok) return response.json();
    } catch {
      /* not ready yet */
    }
    await sleep(150);
  }
  throw new Error('Chrome remote debugger did not start');
}

function createCdp(wsUrl) {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(wsUrl);
    let nextId = 0;
    const pending = new Map();
    const logs = [];

    socket.addEventListener('open', () => {
      resolve({
        logs,
        send(method, params = {}) {
          return new Promise((res, rej) => {
            const id = (nextId += 1);
            pending.set(id, { res, rej });
            socket.send(JSON.stringify({ id, method, params }));
          });
        },
        close() {
          socket.close();
        },
      });
    });
    socket.addEventListener('error', reject);
    socket.addEventListener('message', (event) => {
      let message;
      try {
        message = JSON.parse(event.data);
      } catch {
        return;
      }
      if (message.id && pending.has(message.id)) {
        const { res, rej } = pending.get(message.id);
        pending.delete(message.id);
        if (message.error) rej(new Error(`${message.error.message} (${message.error.code})`));
        else res(message.result);
        return;
      }
      if (message.method === 'Runtime.consoleAPICalled') {
        const text = message.params.args
          .map((arg) => arg.value ?? arg.description ?? arg.type)
          .join(' ');
        logs.push(`console.${message.params.type}: ${text}`);
      } else if (message.method === 'Runtime.exceptionThrown') {
        const detail = message.params.exceptionDetails;
        logs.push(
          `exception: ${detail.exception?.description || detail.text} @ ${detail.url || ''}:${detail.lineNumber || 0}`,
        );
      } else if (message.method === 'Log.entryAdded') {
        logs.push(`log.${message.params.entry.level}: ${message.params.entry.text}`);
      }
    });
  });
}

async function evaluate(cdp, expression) {
  const result = await cdp.send('Runtime.evaluate', {
    expression,
    returnByValue: true,
    awaitPromise: true,
  });
  if (result.exceptionDetails) {
    throw new Error(result.exceptionDetails.text || 'evaluate failed');
  }
  return result.result.value;
}

async function waitForBoard(cdp) {
  for (let i = 0; i < 100; i += 1) {
    const ready = await evaluate(
      cdp,
      `Boolean(document.querySelector('canvas')) && !document.querySelector('#loading')`,
    );
    if (ready) return;
    await sleep(100);
  }
  throw new Error('board did not reach its first frame');
}

async function capture(cdp, file) {
  const { data } = await cdp.send('Page.captureScreenshot', {
    format: 'png',
    fromSurface: true,
    captureBeyondViewport: false,
  });
  await writeFile(path.join(DOCS, file), Buffer.from(data, 'base64'));
  console.log(`[capture] ${file}`);
}

const diagnostics = `(function () {
  const panel = document.querySelector('.detail-panel.is-open');
  return {
    viewport: [innerWidth, innerHeight],
    dpr: devicePixelRatio,
    guides: [...document.querySelectorAll('.edge-guide.is-visible')].map((b) => b.textContent.trim()),
    panel: panel ? panel.dataset.id : null,
    panelRect: panel ? (() => { const r = panel.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)]; })() : null,
    resume: !document.querySelector('.resume-view').hidden,
  };
})()`;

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
  const target = targets.find((item) => item.type === 'page');
  if (!target) throw new Error('no page target');
  cdp = await createCdp(target.webSocketDebuggerUrl);
  await cdp.send('Page.enable');
  await cdp.send('Runtime.enable');
  await cdp.send('Log.enable');

  // Desktop: overview + hover.
  await cdp.send('Emulation.setDeviceMetricsOverride', {
    width: 1600,
    height: 1000,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await cdp.send('Page.navigate', { url: URL });
  await waitForBoard(cdp);
  await sleep(3400);
  console.log('[state] overview', await evaluate(cdp, diagnostics));
  await capture(cdp, 'phase2b-overview.png');

  // Tilt evidence: frame the tall power stage and the MCU together so the
  // raised bodies, side faces and rigid bob are obvious; restore the default
  // intro view afterwards for the hover shots.
  const savedView = await evaluate(
    cdp,
    `(function(){const s=window.__pcbCloud.cameraState;return {x:s.targetFocus.x,y:s.targetFocus.y,zoom:s.targetZoom};})()`,
  );
  await evaluate(cdp, 'window.__pcbCloud.interaction.debugFocus(-26, 2, 2.3)');
  await sleep(1400);
  await capture(cdp, 'phase2b-tilt.png');
  await evaluate(
    cdp,
    `window.__pcbCloud.interaction.debugFocus(${savedView.x}, ${savedView.y}, ${savedView.zoom})`,
  );
  await sleep(1300);

  // Activation evidence: frame the large power stage and freeze three levels
  // (power 0.95, cap bank 0.80, MCU source breathing 0.16). The live CPU pulse
  // timing is exercised by the normal run and by the smoothness sampler.
  await evaluate(cdp, 'window.__pcbCloud.interaction.debugFocus(-26, 2, 2.3)');
  await sleep(1300);
  await evaluate(
    cdp,
    'window.__pcbCloud.interaction.debugSetActivation([0.16,0.95,0.8,0.0,0.4,0.55,0.0,0.0,0.0,0.0])',
  );
  await sleep(200);
  console.log(
    '[state] activation',
    await evaluate(cdp, 'Array.from(window.__pcbCloud.uniforms.uActivation.value)'),
  );
  await capture(cdp, 'phase2b-activation.png');
  await evaluate(cdp, 'window.__pcbCloud.interaction.debugReleaseActivation()');
  await evaluate(
    cdp,
    `window.__pcbCloud.interaction.debugFocus(${savedView.x}, ${savedView.y}, ${savedView.zoom})`,
  );
  await sleep(1300);

  await cdp.send('Input.dispatchMouseEvent', {
    type: 'mouseMoved',
    x: 800,
    y: 500,
    button: 'none',
    pointerType: 'mouse',
  });
  await sleep(1400);
  console.log('[state] hover', await evaluate(cdp, diagnostics));
  const slotState = await evaluate(cdp, 'window.__pcbCloud.interaction.debugState()');
  const hoverSlot = slotState.a.index >= 0 ? 0 : 1;
  await evaluate(
    cdp,
    `window.__pcbCloud.interaction.debugSetProgress(${hoverSlot}, 0.5)`,
  );
  await sleep(260);
  console.log('[state] explode-mid', await evaluate(cdp, diagnostics));
  await capture(cdp, 'phase2b-explode-mid.png');
  await evaluate(cdp, `window.__pcbCloud.interaction.debugSetProgress(${hoverSlot}, 1)`);
  await sleep(260);
  console.log('[state] explode-full', await evaluate(cdp, diagnostics));
  await capture(cdp, 'phase2b-explode-full.png');

  // Mobile: tap the MCU open.
  await cdp.send('Emulation.setDeviceMetricsOverride', {
    width: 390,
    height: 844,
    deviceScaleFactor: 1,
    mobile: true,
  });
  await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 2 });
  await cdp.send('Page.navigate', { url: URL });
  await waitForBoard(cdp);
  await sleep(3400);
  await cdp.send('Input.dispatchTouchEvent', {
    type: 'touchStart',
    touchPoints: [{ x: 195, y: 422, radiusX: 2, radiusY: 2, force: 1, id: 1 }],
  });
  await sleep(70);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await sleep(1300);
  console.log('[state] mobile', await evaluate(cdp, diagnostics));
  await capture(cdp, 'phase2-mobile.png');

  // Desktop resume mode.
  await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: false });
  await cdp.send('Emulation.setDeviceMetricsOverride', {
    width: 1600,
    height: 1000,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await cdp.send('Page.navigate', { url: URL });
  await waitForBoard(cdp);
  await sleep(3200);
  await evaluate(cdp, `document.querySelector('.resume-toggle').click()`);
  await sleep(600);
  console.log('[state] resume', await evaluate(cdp, diagnostics));
  await capture(cdp, 'phase2-resume.png');

  console.log('[console]');
  for (const line of cdp.logs) console.log(`  ${line}`);
} finally {
  if (cdp) cdp.close();
  chrome.kill('SIGTERM');
  await sleep(300);
  chrome.kill('SIGKILL');
}
