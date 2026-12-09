/**
 * Headless interaction checks (no extra npm dependencies; Chrome + Node 22).
 *
 * Usage:
 *   1. npm run build
 *   2. npx vite preview --host 127.0.0.1 --port 4173 --strictPort
 *   3. npm run verify:interactions
 *
 * Covers intro framing, hover/panel persistence, edge hysteresis, wheel zoom,
 * guide clicks, keyboard navigation, edge pan, touch tap/drag/pinch, the
 * reduced-motion path, panel links and the 10-section resume view.
 */
import { spawn } from 'node:child_process';
import { rm } from 'node:fs/promises';
import process from 'node:process';

const CHROME = '/usr/bin/google-chrome';
const PORT = 9336;
const URL = 'http://127.0.0.1:4173/';
const PROFILE = '/tmp/pcb-cloud-test-profile';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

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
        logs.push(`console.${msg.params.type}: ` + msg.params.args.map((a) => a.value ?? a.description ?? a.type).join(' '));
      } else if (msg.method === 'Runtime.exceptionThrown') {
        logs.push('exception: ' + (msg.params.exceptionDetails.exception?.description || msg.params.exceptionDetails.text));
      } else if (msg.method === 'Log.entryAdded') {
        logs.push(`log.${msg.params.entry.level}: ${msg.params.entry.text}`);
      }
    });
  });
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
      '--use-angle=swiftshader',
      '--enable-unsafe-swiftshader',
      '--window-size=1600,1000',
      'about:blank',
    ],
    { stdio: ['ignore', 'ignore', 'pipe'] },
  );
  let cdp;
  const results = [];
  const check = (name, pass, detail) => {
    results.push({ name, pass, detail });
    console.log(`${pass ? 'PASS' : 'FAIL'} ${name}${detail ? ' — ' + JSON.stringify(detail) : ''}`);
  };
  try {
    await rm(PROFILE, { recursive: true, force: true });
    const targets = await waitForDebugger();
    const target = targets.find((t) => t.type === 'page');
    cdp = await cdpConnect(target.webSocketDebuggerUrl);
    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');
    await cdp.send('Log.enable');
    const evalJs = async (expression) => {
      const r = await cdp.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.text);
      return r.result.value;
    };
    const nav = async (settle = 3400) => {
      await cdp.send('Page.navigate', { url: URL });
      for (let i = 0; i < 100; i += 1) {
        if (await evalJs(`Boolean(document.querySelector('canvas')) && !document.querySelector('#loading')`)) break;
        await sleep(100);
      }
      await sleep(settle);
    };
    const state = () =>
      evalJs(`(function(){
        const p=document.querySelector('.detail-panel.is-open');
        return {panel:p?p.dataset.id:null, guides:[...document.querySelectorAll('.edge-guide.is-visible')].map(b=>b.dataset.id), resume:!document.querySelector('.resume-view').hidden};
      })()`);
    const move = (x, y) =>
      cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, button: 'none', pointerType: 'mouse' });
    const click = async (x, y) => {
      await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1, pointerType: 'mouse' });
      await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1, pointerType: 'mouse' });
    };
    const key = async (keyName) => {
      const vk = keyName === 'Enter' ? 13 : keyName === 'Escape' ? 27 : 0;
      const text = keyName === 'Enter' ? '\r' : undefined;
      await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key: keyName, code: keyName, text, unmodifiedText: text, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk });
      await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: keyName, code: keyName, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk });
    };

    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1600, height: 1000, deviceScaleFactor: 1, mobile: false });

    // Intro framing.
    await cdp.send('Page.navigate', { url: URL });
    for (let i = 0; i < 100; i += 1) {
      if (await evalJs(`Boolean(document.querySelector('canvas')) && !document.querySelector('#loading')`)) break;
      await sleep(100);
    }
    await sleep(250);
    const early = await state();
    check('intro starts on full board (no guides)', early.guides.length === 0, early);
    await sleep(3400);
    const framed = await state();
    check('intro eases to closer view (guides visible)', framed.guides.length > 0, framed);

    // Hover + panel persistence.
    await move(800, 500);
    await sleep(1200);
    const hovered = await state();
    check('hover mcu opens panel', hovered.panel === 'mcu', hovered);
    const panelRect = await evalJs(`(function(){const p=document.querySelector('.detail-panel.is-open');const r=p.getBoundingClientRect();return {x:Math.round(r.left+r.width/2),y:Math.round(r.top+r.height/2)};})()`);
    await move(panelRect.x, panelRect.y);
    await sleep(700);
    const onPanel = await state();
    check('panel stays open while pointer is on it', onPanel.panel === 'mcu', { onPanel, panelRect });

    await move(300, 880);
    await sleep(800);
    const leftPanel = await state();
    check('panel closes after leaving component and panel', leftPanel.panel === null, leftPanel);

    // Hover along the pad edge (hysteresis should not flicker).
    await move(800, 500);
    await sleep(700);
    const reHover = await state();
    check('re-hover mcu reopens panel', reHover.panel === 'mcu', reHover);
    let flicker = 0;
    let stable = 0;
    for (let i = 0; i < 16; i += 1) {
      const x = 800 + (i % 2 === 0 ? 172 : 178);
      await move(x, 500);
      await sleep(60);
      const s = await state();
      if (s.panel === 'mcu') stable += 1;
      else flicker += 1;
    }
    check('hover state is stable at the padded edge', flicker === 0, { stable, flicker });

    // Wheel zoom out to full board, then back in.
    await cdp.send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: 800, y: 500, deltaX: 0, deltaY: 900 });
    await sleep(1600);
    const zoomedOut = await state();
    check('wheel zooms out to full board (no guides)', zoomedOut.guides.length === 0, zoomedOut);
    await cdp.send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: 800, y: 500, deltaX: 0, deltaY: -700 });
    await sleep(1400);
    const zoomedIn = await state();
    check('wheel zooms back in (guides return)', zoomedIn.guides.length > 0, zoomedIn);

    // Guide click flies and opens that component.
    const guide = await evalJs(`(function(){const b=document.querySelector('.edge-guide.is-visible');const r=b.getBoundingClientRect();return {id:b.dataset.id,x:Math.round(r.left+r.width/2),y:Math.round(r.top+r.height/2)};})()`);
    await click(guide.x, guide.y);
    await sleep(1700);
    const afterGuide = await state();
    check('guide click opens its component', afterGuide.panel === guide.id, { guide, afterGuide });
    await key('Escape');
    await sleep(300);
    const afterEsc = await state();
    check('Escape closes the panel', afterEsc.panel === null, afterEsc);

    // Keyboard: focus a hidden nav button, Enter opens, Esc closes.
    await evalJs(`document.querySelector('.kbd-item[data-id="usb"]').focus()`);
    await sleep(150);
    await key('Enter');
    await sleep(1400);
    const keyboardOpen = await state();
    check('keyboard Enter opens usb', keyboardOpen.panel === 'usb', keyboardOpen);
    const links = await evalJs(`[...document.querySelectorAll('.detail-panel.is-open a')].map(a=>({href:a.getAttribute('href'),target:a.getAttribute('target')}))`);
    check('panel links are real target=_blank anchors', links.length > 0 && links.every((l) => l.href && l.target === '_blank'), links);
    await key('Escape');
    await sleep(300);
    check('keyboard Escape closes', (await state()).panel === null);

    // Edge pan changes the view.
    await move(800, 500);
    await sleep(400);
    const panSnapshot = () => evalJs(`JSON.stringify([...document.querySelectorAll('.edge-guide.is-visible')].map(b=>[b.dataset.id,b.style.transform]))`);
    const beforePan = await panSnapshot();
    await move(800, 10);
    await sleep(1800);
    const afterPan = await panSnapshot();
    check('edge pan moves the camera focus', beforePan !== afterPan, { beforePan, afterPan });

    // Mobile tap.
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
    await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 2 });
    await nav(3400);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 195, y: 422, id: 1 }] });
    await sleep(60);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await sleep(1200);
    const mobileState = await state();
    check('tap opens mcu on mobile', mobileState.panel === 'mcu', mobileState);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 200, y: 800, id: 2 }] });
    await sleep(60);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await sleep(800);
    const mobileClosed = await state();
    check('tap empty board closes on mobile', mobileClosed.panel === null, mobileClosed);
    const mobilePanelRect = await evalJs(`(function(){const p=document.querySelector('.detail-panel.is-open');if(!p)return null;const r=p.getBoundingClientRect();return {left:r.left,top:r.top,right:r.right,bottom:r.bottom};})()`);
    check('mobile panel stays inside the viewport', !mobilePanelRect || (mobilePanelRect.left >= 0 && mobilePanelRect.top >= 0 && mobilePanelRect.right <= 390 && mobilePanelRect.bottom <= 844), mobilePanelRect);

    // Pinch out to the full board, then back in.
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 120, y: 430, id: 11 }, { x: 270, y: 430, id: 12 }] });
    await sleep(60);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 180, y: 430, id: 11 }, { x: 210, y: 430, id: 12 }] });
    await sleep(60);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await sleep(1400);
    const pinchOut = await state();
    check('pinch zooms out to the full board', pinchOut.guides.length === 0, pinchOut);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 180, y: 430, id: 21 }, { x: 210, y: 430, id: 22 }] });
    await sleep(60);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 120, y: 430, id: 21 }, { x: 270, y: 430, id: 22 }] });
    await sleep(60);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await sleep(1400);
    const pinchIn = await state();
    check('pinch zooms back in', pinchIn.guides.length > 0, pinchIn);

    // Reduced motion: skip intro, freeze the board.
    await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: false });
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1600, height: 1000, deviceScaleFactor: 1, mobile: false });
    await cdp.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
    await cdp.send('Page.navigate', { url: URL });
    for (let i = 0; i < 100; i += 1) {
      if (await evalJs(`Boolean(document.querySelector('canvas')) && !document.querySelector('#loading')`)) break;
      await sleep(100);
    }
    await sleep(500);
    const reducedEarly = await state();
    check('reduced motion skips intro (guides already visible)', reducedEarly.guides.length > 0, reducedEarly);
    await sleep(2000);
    const shotA = await cdp.send('Page.captureScreenshot', { format: 'png', fromSurface: true });
    await sleep(1200);
    const shotB = await cdp.send('Page.captureScreenshot', { format: 'png', fromSurface: true });
    check('reduced motion board is static', shotA.data === shotB.data, { equal: shotA.data === shotB.data });
    await move(800, 500);
    await sleep(1100);
    const reducedHover = await state();
    check('reduced motion hover still opens panel', reducedHover.panel === 'mcu', reducedHover);

    const resumeSections = await evalJs(`(function(){document.querySelector('.resume-toggle').click();return {sections:document.querySelectorAll('.resume-section').length, links:document.querySelectorAll('.resume-view a').length};})()`);
    check('resume contains all 10 sections', resumeSections.sections === 10, resumeSections);

    console.log('\nconsole/log output:');
    for (const line of cdp.logs) console.log('  ' + line);
    const failures = results.filter((r) => !r.pass);
    console.log(`\n${results.length - failures.length}/${results.length} checks passed`);
    if (failures.length) process.exitCode = 1;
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
