// Makes the Play Store pictures from the real app:  node tools/store-images.mjs   (needs Chrome)
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const CHROME = process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const OUT = resolve('store'); mkdirSync(OUT, { recursive: true });
const server = spawn(process.execPath, ['server.mjs'], { env: { ...process.env, PORT: '5199' } });
const chrome = spawn(CHROME, ['--headless=new', '--remote-debugging-port=9333', '--mute-audio', '--no-first-run', `--user-data-dir=${mkdtempSync(join(tmpdir(), 'shq-'))}`, 'about:blank']);
const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });
const stop = (code) => { server.kill(); chrome.kill(); process.exit(code); };
setTimeout(() => { console.log('took too long'); stop(1); }, 80000);

async function open(url, w, h, dpr) {
  let t;
  for (let i = 0; !t && i < 40; i++) { try { t = await (await fetch('http://127.0.0.1:9333/json/new?about:blank', { method: 'PUT' })).json(); } catch { await wait(250); } }
  const ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise((r) => { ws.onopen = r; });
  let id = 0; const calls = new Map();
  ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id) { calls.get(m.id)(m); calls.delete(m.id); } };
  const send = (method, params = {}) => new Promise((r) => { calls.set(++id, (m) => { if (m.error) console.log(method, m.error.message); r(m.result); }); ws.send(JSON.stringify({ id, method, params })); });
  await send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: dpr, mobile: dpr > 1 });
  await send('Emulation.setScrollbarsHidden', { hidden: true });
  await send('Emulation.setTimezoneOverride', { timezoneId: 'Pacific/Auckland' });
  await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] });
  await send('Page.navigate', { url }); await wait(1500);
  const js = async (code) => { const r = await send('Runtime.evaluate', { expression: `(async()=>{${code}})()`, awaitPromise: true, returnByValue: true, userGesture: true }); if (r.exceptionDetails) console.log('page error', r.exceptionDetails.exception?.description); return r.result?.value; };
  const shot = async (name, clear) => { if (clear) await send('Emulation.setDefaultBackgroundColorOverride', { color: { r: 0, g: 0, b: 0, a: 0 } }); writeFileSync(join(OUT, name), Buffer.from((await send('Page.captureScreenshot', { format: 'png' })).data, 'base64')); console.log(name); };
  return { send, js, shot };
}

const APP = 'http://localhost:5199/';
const first = await open(APP, 405, 720, 8 / 3);
// a learner with some days behind them
await first.js(`
  const s = await import('./js/store.js'); const now = Date.now();
  const all = (await import('./js/content.js')).units();
  let day = 12; const at = (d) => s._setNow(() => now - d * 86400000);
  for (const u of all.slice(0, 5)) { for (const l of u.lessons) { at(Math.max(1, Math.round(day))); s.completeLesson(l.id, { correct: 13, total: 14 }); day -= .65; } s.completeStory(u.id); s.completeCheckpoint(u.id, { correct: 19, total: 20 }); }
  at(1); s.completeLesson(all[5].lessons[0].id, { correct: 14, total: 14 }); s._setNow(); Object.values(s.getState().srs).forEach((c, i) => { c.due = now + (i < 8 ? -1 : 1 + i % 9) * 86400000; });
  s.setFlag('speechNote', true); s.setFlag('reminderSeen', true); s.setSetting('sound', false); s.save();`);

const NEXT = `const next = () => document.querySelector('.card-next') || [...document.querySelectorAll('.pager-foot button')].pop(); const sleep = (ms) => new Promise(r => setTimeout(r, ms));`;
let turn = Promise.resolve(); // one tab in front at a time: Chrome pauses animations in the others
const jobs = {
  '1-journey': ['#/', ''],
  '3-rule': ['#/lesson/u03l2', `${NEXT} next().click(); await sleep(200); const { lessonSteps } = await import('./js/steps.js'); const { cardFor } = await import('./js/cards.js'); const { getLesson } = await import('./js/content.js'); const card = cardFor(lessonSteps(getLesson('u03l2').lesson).find((s) => s.type === 'rule')); document.querySelector('.ex-body').replaceChildren(card.el); document.querySelector('.card-next').textContent = card.label;`],
  '7-words': ['#/lesson/u06l2', `${NEXT} next().click(); await sleep(200);`],
  '4-why': ['#/lesson/u03l2', `const sleep = (ms) => new Promise(r => setTimeout(r, ms)); const a = (await import('./js/content.js')).getLesson('u03l2').lesson.exercises[0]; (await import('./js/exercises.js')).runSession(document.querySelector('.screen'), [a], {}); await sleep(300); const o = [...document.querySelectorAll('.option')]; const right = a.options?.[a.answer] ?? a.answer; o.find(b => !b.innerText.includes(right)).click(); await sleep(200); [...document.querySelectorAll('.ex-foot button')].find(b => b.innerText === 'Check')?.click();`],
  '5-speaking': ['#/speak', `document.querySelector('.btn-wide').click();`],
  '6-story': ['#/story/u05', ''],
  '8-verbs': ['#/verbs', ''],
  '2-map': ['#/', `document.querySelector('.stop, .road, .map')?.scrollIntoView(); window.scrollBy(0, 330);`],
};
await Promise.all([
  ...Object.entries(jobs).map(async ([name, [hash, code]]) => { const p = await open(APP + hash, 405, 720, 8 / 3); await wait(1200); if (code) await p.js(code); await wait(1500); await (turn = turn.then(async () => { await p.send('Page.bringToFront'); await wait(900); await p.shot(`${name}.png`); })); }),
  open(pathToFileURL(join(OUT, 'banner.html')), 1024, 500, 1).then((p) => p.shot('banner.png')),
  open(pathToFileURL(join(OUT, 'icon.html')), 512, 512, 1).then((p) => p.shot('icon.png', true)),
]);
stop(0);
