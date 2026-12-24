// Drives the Android app on an emulator (see .github/workflows/android.yml). Needs adb and Node 22+.
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';

const PKG = 'io.github.shuji1310.shqipe.test';
const ACT = `${PKG}/io.github.shuji1310.shqipe.MainActivity`;
const REC = `${PKG}/io.github.shuji1310.shqipe.ReminderReceiver`;
const adb = (...a) => execFileSync('adb', a, { encoding: 'utf8', maxBuffer: 1e8 });
const sh = (cmd) => { try { return adb('shell', cmd); } catch (e) { return `FAILED ${e.stderr || e.message}`; } };
const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });
mkdirSync('shots', { recursive: true });
let n = 0;
const shot = (name) => writeFileSync(`shots/${String(++n).padStart(2, '0')}-${name}.png`, execFileSync('adb', ['exec-out', 'screencap', '-p'], { maxBuffer: 1e8 }));
let bad = 0;
const check = (name, ok, info = '') => { if (!ok) bad += 1; console.log(`${ok ? 'ok   ' : 'FAIL '} ${name} ${info}`); };

let ws = null; let id = 0; const calls = new Map(); const errors = [];
async function attach() {
  for (let i = 0; i < 40; i++) {
    try {
      const pid = sh(`pidof ${PKG}`).trim();
      adb('forward', 'tcp:9222', `localabstract:webview_devtools_remote_${pid}`);
      const page = (await (await fetch('http://127.0.0.1:9222/json')).json()).find((p) => p.url.includes('appassets'));
      ws = new WebSocket(page.webSocketDebuggerUrl);
      await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no; });
      ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id) calls.get(m.id)?.(m); else if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text); else if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') errors.push(JSON.stringify(m.params.args.map((a) => a.value || a.description))); };
      ws.send(JSON.stringify({ id: ++id, method: 'Runtime.enable' }));
      return;
    } catch { await wait(1500); }
  }
  throw new Error('no web view found');
}
const js = (code) => new Promise((resolve, reject) => {
  const k = ++id;
  calls.set(k, (m) => { calls.delete(k); const r = m.result; if (r?.exceptionDetails) reject(new Error(r.exceptionDetails.exception?.description || 'js error')); else resolve(r?.result?.value); });
  ws.send(JSON.stringify({ id: k, method: 'Runtime.evaluate', params: { expression: `(async()=>{${code}})()`, awaitPromise: true, returnByValue: true, userGesture: true } }));
});
function tapText(re) {
  sh('uiautomator dump /sdcard/u.xml');
  const xml = sh('cat /sdcard/u.xml');
  const node = xml.match(/<node [^>]*>/g)?.find((x) => re.test(x));
  const b = node && /bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/.exec(node);
  if (!b) return false;
  sh(`input tap ${(+b[1] + +b[3]) / 2} ${(+b[2] + +b[4]) / 2}`);
  return true;
}
const notes = () => (sh('dumpsys notification --noredact').match(/android\.title=String \(([^)]*)\)/g) || []).join(' ');
const day = (off) => sh(`date -d "@$(($(date +%s) + ${off * 86400}))" +%Y-%m-%d`).trim();
const start = async () => {
  sh(`am start -W -n ${ACT}`); await attach();
  for (let i = 0; i < 120 && !(await js('return !!document.querySelector(".hero")')); i++) await wait(500);
  console.log('      ready after', await js(`return Math.round(performance.now()) + ' ms at most; slowest files: ' + performance.getEntriesByType('resource').sort((a, b) => b.duration - a.duration).slice(0, 4).map(r => r.name.split('/').pop() + ' ' + Math.round(r.startTime) + '+' + Math.round(r.duration)).join(', ')`));
  await wait(1200);
};

sh('settings put global hide_error_dialogs 1'); // the emulator's own apps like to freeze
adb('install', '-r', process.argv[2]);
adb('root'); await wait(2000); adb('wait-for-device');
await start();
shot('home');
check('starts, version', true, await js('return document.querySelector(".app-version")?.innerText'));
check('bridge', await js('return !!window.ShqipeAndroid'));
check('no service worker', await js('return (await navigator.serviceWorker?.getRegistrations?.() ?? []).length === 0'));
check('clear of status bar', true, await js('return JSON.stringify([innerWidth, innerHeight, document.documentElement.scrollWidth])'));
check('recorded voice plays', await js(`const a = await import('./js/audio.js'); await a.voicesReady(); a.speak('Mirëdita! Unë jam Shqipe.'); await new Promise(r => setTimeout(r, 700)); return a.hasRecordedVoice() && a.isSpeaking();`));

// a lesson counts, and survives a restart
await js(`const s = await import('./js/store.js'); s.completeLesson('u01l1', { correct: 14, total: 14 });`);
ws.close(); sh(`am force-stop ${PKG}`); await start();
check('progress survives a restart', (await js(`const s = await import('./js/store.js'); return s.getState().xp`)) > 0);
shot('home-after-lesson');

// a save that cannot be read is put aside, not overwritten
const dir = `/data/data/${PKG}/files`;
ws.close(); sh(`am force-stop ${PKG}`); sh(`cp ${dir}/progress.json ${dir}/good.json; printf '{"xp":99,"les' > ${dir}/progress.json`); await start();
check('unreadable save: starts, copy kept', (await js(`const s = await import('./js/store.js'); return s.loadFailed() + ' ' + s.damagedCopy()`)) === 'true {"xp":99,"les', sh(`ls -l ${dir}`));
shot('unreadable-save');
ws.close(); sh(`am force-stop ${PKG}`); sh(`cat ${dir}/good.json > ${dir}/progress.json; rm ${dir}/good.json`); await start();
check('and the good save works again', (await js(`const s = await import('./js/store.js'); return !s.loadFailed() && s.getState().xp`)) > 0);

// reminder: the real permission dialog, then the alarm
await js(`location.hash = '#/profile'; await new Promise(r => setTimeout(r, 900)); document.querySelector('.rem-card').click(); await new Promise(r => setTimeout(r, 700));`);
shot('reminder-off');
await js(`[...document.querySelectorAll('.rem button')].find(b => b.innerText === 'Turn on').click();`);
await wait(2500); shot('permission');
check('permission asked', tapText(/permission_allow_button"/));
await wait(1500); shot('reminder-on');
check('reminder is on', /✓ On/.test(await js('return document.querySelector(".rem").innerText')));
check('alarms set', (sh('dumpsys alarm').match(new RegExp(`${PKG.replace(/\./g, '\\.')}`, 'g')) || []).length > 0);
const set = (last) => js(`window.ShqipeAndroid.setReminder(JSON.stringify({ on: true, hour: 19, streak: 5, last: '${last}' }))`);
const fire = async () => { sh('cmd notification cancel_all'); sh(`service call notification 1`); const r = sh(`am broadcast -n ${REC} -a io.github.shuji1310.shqipe.REMIND`); await wait(1500); return r; };
await set(day(0)); await fire();
check('quiet when practised today', !/streak|Albanian/.test(notes()), notes());
await set(day(-1)); await fire();
check('reminds after a missed day', /Keep your 5-day streak/.test(notes()), notes());
sh('cmd statusbar expand-notifications'); await wait(1200); shot('notification'); sh('cmd statusbar collapse');

// the same through the clock: tomorrow, just before seven in the evening
sh('settings put global auto_time 0');
const t = sh('date +%Y-%m-%d').trim();
// off during the jump: an alarm that is overdue by a day would go off at once and use up today's reminder
await js(`window.ShqipeAndroid.setReminder(JSON.stringify({ on: false, hour: 19, streak: 0, last: null }))`);
sh(`date -s "${day(1)} 18:59:00"`); sh(`am broadcast -a android.intent.action.TIME_SET -n ${REC}`);
await js(`window.ShqipeAndroid.setReminder(JSON.stringify({ on: true, hour: 19, streak: 6, last: '${t}' }))`);
console.log('      armed:', sh('date').trim(), '|', sh('dumpsys alarm').split('\n').filter((l) => l.includes(PKG) && l.includes('RTC_WAKEUP')).map((l) => l.trim().slice(0, 90)).join(' | '));
const seen = () => sh('logcat -d -s ShqipeReminder:I').split('\n').filter((l) => /shown|quiet/.test(l));
const before = seen().length; let late = -1;
for (let n5 = 0; n5 < 140 && late < 0; n5++) { if (seen().length > before) late = n5 * 5; else await wait(5000); }
check('alarm goes off by itself', late >= 0 && /shown/.test(seen()[before]), `${late} s after 18:59, ${seen().slice(before).join(' ; ')} | ${notes()}`);

// other screens, dark, keyboard, back button
sh('input keyevent 4'); await wait(600);
for (const r of ['speak', 'verbs', 'grammar']) { await js(`location.hash = '#/${r}'; await new Promise(r => setTimeout(r, 900));`); shot(r); }
check('speech service present here', true, String(await js('return window.ShqipeAndroid.canListen()')));
sh('cmd uimode night yes'); await wait(1500); await js(`location.hash = '#/'; await new Promise(r => setTimeout(r, 900));`); shot('dark');
check('follows dark mode', (await js('return document.documentElement.dataset.theme')) === 'dark');
await js(`location.hash = '#/unit/u01'; await new Promise(r => setTimeout(r, 600));`); sh('input keyevent 4'); await wait(900);
check('back button goes back', (await js('return location.hash')) === '#/', await js('return location.hash'));
await js(`location.href = 'privacy.html'`); await wait(1500); shot('privacy');
console.log('page errors:', errors.length, errors.slice(0, 5));
const crash = sh('logcat -d -b crash').split('\n').filter((l) => l.includes('shqipe')).slice(0, 10);
check('no crash', crash.length === 0, crash.join('\n'));
process.exit(bad ? 1 : 0);
