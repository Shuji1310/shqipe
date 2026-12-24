// Daily streak reminder, three layers:
//  1. A push at the chosen time, sent by GitHub (.github/workflows/reminder.yml). GitHub only knows
//     where and when to knock (the code copied from here); the service worker decides on the phone
//     whether there is anything to say, so progress never leaves the device.
//  2. Until that is connected, Android's own background check (periodic sync), about once a day.
//  3. Any phone: a daily event in the phone's calendar.
import * as store from './store.js';
import { hashString } from './check.js';
import { h, clear, sheet, toast } from './ui.js';
import { android, askNotify, onAndroid } from './native.js';

const PUSH_KEY = 'BI353WZQCCgZ-ebCmMoECUWLMcPXd8gbmWTcYDJYKnNW0mCpSNmMno9I4s9s8OFOP6ld9-7vaBKPT_Yd8_eADas'; // public half; the private half is a GitHub secret
const core = () => self.ShqipeReminder;
const HOURS = Array.from({ length: 16 }, (_, i) => i + 7); // 7:00 … 22:00, one .ics file each in reminders/
const time = (hour) => `${String(hour).padStart(2, '0')}:00`;
const isIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

const canPush = () => 'serviceWorker' in navigator && 'Notification' in window && 'PushManager' in window;

function registration() {
  if (!('serviceWorker' in navigator)) return Promise.resolve(null);
  return Promise.race([navigator.serviceWorker.ready, new Promise((r) => { setTimeout(r, 4000, null); })]);
}

const stateUrl = () => new URL(core().KEY, document.baseURI).href;
async function readState() {
  try { const hit = await (await caches.open(core().CACHE)).match(stateUrl()); return hit ? await hit.json() : {}; } catch { return {}; }
}

/** Hand the service worker what it needs to know; it cannot read localStorage. */
async function writeState() {
  if (android) { // the app keeps its own alarm
    const s = store.getState().streak;
    android.setReminder(JSON.stringify({ on: !!store.settings().reminder, hour: store.settings().reminderHour, streak: s.current, last: s.last }));
    return;
  }
  if (!('caches' in window) || !core()) return;
  const old = await readState();
  const s = store.getState().streak;
  const next = { on: !!store.settings().reminder, streak: s.current, last: s.last, notified: old.notified || null, pushed: old.pushed || null };
  await (await caches.open(core().CACHE)).put(stateUrl(), new Response(JSON.stringify(next), { headers: { 'Content-Type': 'application/json' } }));
}

const bytes = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const b64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

/** This phone's push address (made on first use), or null. */
async function subscription() {
  const reg = await registration();
  if (!reg || !reg.pushManager) return null;
  const have = await reg.pushManager.getSubscription();
  if (have) return have;
  const made = reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes(PUSH_KEY) });
  made.catch(() => {});
  return Promise.race([made, new Promise((r) => { setTimeout(r, 30000, null); })]); // some browsers never answer
}

/** The text GitHub needs: where to send, at which hour, in which time zone. */
function makeCode(sub) {
  const data = { h: store.settings().reminderHour, z: Intl.DateTimeFormat().resolvedOptions().timeZone, e: sub.endpoint, k: b64(sub.getKey('p256dh')), a: b64(sub.getKey('auth')) };
  return `shqipe1.${b64(new TextEncoder().encode(JSON.stringify(data)))}`;
}
const isCopied = (code) => store.getFlag('pushCode') === hashString(code);

/** -> { status:'unsupported'|'blocked'|'ask'|'off'|'error'|'copy'|'waiting'|'connected', code? } */
async function phoneStatus() {
  if (!canPush()) return { status: 'unsupported' };
  if (Notification.permission === 'denied') return { status: 'blocked' };
  if (Notification.permission !== 'granted') return { status: 'ask' };
  if (!store.settings().reminder) return { status: 'off' };
  let sub = null;
  try { sub = await subscription(); } catch { /* offline, or no push service */ }
  if (!sub) return { status: 'error' };
  const code = makeCode(sub);
  const copied = isCopied(code);
  store.setFlag('pushTodo', !copied);
  if (!copied) return { status: 'copy', code };
  const { pushed } = await readState();
  return { status: pushed && Date.now() - pushed < 3 * 86400000 ? 'connected' : 'waiting', code };
}

/** Android's background check, the fallback while no push has arrived. */
async function periodicCheck(on) {
  if (!('ServiceWorkerRegistration' in window) || !('periodicSync' in ServiceWorkerRegistration.prototype)) return;
  const reg = await navigator.serviceWorker.getRegistration();
  if (!reg) return;
  if (on) await reg.periodicSync.register(core().TAG, { minInterval: 12 * 3600 * 1000 });
  else await reg.periodicSync.unregister(core().TAG);
}

let timer = null;
export function startReminders() {
  const sync = () => { clearTimeout(timer); timer = null; writeState().catch(() => {}); };
  sync();
  store.onChange(() => { clearTimeout(timer); timer = setTimeout(sync, 300); });
  document.addEventListener('visibilitychange', () => { if (document.hidden && timer) sync(); });
  if (!android && store.settings().reminder) {
    phoneStatus().catch(() => {}); // notices when the phone has changed its address
    periodicCheck(true).catch(() => {}); // refused unless installed: fine
  }
}

/** Something is left to do before reminders arrive. */
export const reminderTodo = () => !!store.settings().reminder && !!store.getFlag('pushTodo');

async function testNotification() {
  const reg = await registration();
  if (!reg) { toast('Reload the app once, then try again.'); return; }
  const s = store.streak();
  const yesterday = new Date();
  yesterday.setDate(yesterday.getDate() - 1);
  const m = core().message({ streak: s.current, last: core().dayKey(yesterday) }, new Date());
  await reg.showNotification(m.title, { body: m.body, icon: 'icons/icon-192.png', tag: core().TAG });
}

function calendarLink(hour) {
  if (isIOS()) return new URL(`reminders/${String(hour).padStart(2, '0')}.ics`, document.baseURI).href;
  const day = core().dayKey(new Date()).replace(/-/g, '');
  const hh = String(hour).padStart(2, '0');
  const q = new URLSearchParams({
    action: 'TEMPLATE', text: '🦅 Shqipe: 5 minutes of Albanian', details: 'Keep your streak going.',
    dates: `${day}T${hh}0000/${day}T${hh}1000`, recur: 'RRULE:FREQ=DAILY',
  });
  return `https://calendar.google.com/calendar/render?${q}`;
}

function phoneText(status) {
  const at = time(store.settings().reminderHour);
  return {
    unsupported: isIOS()
      ? 'First install Shqipe: in Safari tap Share, then “Add to Home Screen”. Open it from there and come back here.'
      : 'This browser cannot receive reminders. Use the calendar below.',
    blocked: 'Blocked in your phone settings. Allow notifications for Shqipe there, then come back.',
    ask: `Around ${at}, only on days you have not practised yet.`,
    off: `Around ${at}, only on days you have not practised yet.`,
    error: 'Could not reach the notification service. Check your internet and try again.',
    copy: 'One step left: copy your code and paste it to Claude. You need a new code only when you change the time.',
    waiting: `Code copied. Paste it to Claude if you have not done so. This changes to “Connected” after the first reminder.`,
    connected: `✓ Connected. Comes around ${at}, only on days you have not practised yet.`,
  }[status];
}

function step(icon, title, text, ...actions) {
  return h('div', { class: 'rem-step' },
    h('span', { class: 'rem-icon', 'aria-hidden': 'true' }, icon),
    h('div', { class: 'rem-text' }, h('strong', null, title), h('span', null, text), h('div', { class: 'rem-row' }, actions)));
}

async function copyCode(code) {
  try { await navigator.clipboard.writeText(code); } catch {
    window.prompt('Copy this code:', code);
  }
  store.setFlag('pushCode', hashString(code));
  store.setFlag('pushTodo', false);
  toast('Code copied. Now paste it to Claude.', { ms: 4000 });
}

/** In the Android app: one switch and a time. */
async function drawAndroid(box) {
  const on = store.settings().reminder;
  const perm = android.notifyStatus();
  const pick = h('select', { class: 'rem-time', 'aria-label': 'Reminder time' }, HOURS.map((x) => h('option', { value: String(x) }, time(x))));
  pick.value = String(store.settings().reminderHour);
  pick.addEventListener('change', () => { store.setSetting('reminderHour', Number(pick.value)); drawAndroid(box); });
  const turnOn = async () => {
    const answer = perm === 'granted' ? perm : await askNotify();
    store.setSetting('reminder', answer === 'granted');
    if (answer === 'granted') toast('Reminder is on.');
    await drawAndroid(box);
  };
  const btn = (label, onclick, main) => h('button', { type: 'button', class: `btn me-small-btn${main ? ' btn-primary' : ''}`, onclick }, label);
  const working = on && perm === 'granted';
  const text = perm === 'denied' ? 'Notifications are switched off for Shqipe. Allow them in the settings, then come back.'
    : working ? `✓ On. Comes around ${time(store.settings().reminderHour)}, only on days you have not practised yet.`
      : `Comes around ${time(store.settings().reminderHour)}, only on days you have not practised yet.`;
  clear(box).append(
    h('label', { class: 'rem-when' }, h('strong', null, 'Remind me at'), pick),
    step('🔔', 'Daily reminder', text,
      perm === 'denied' ? btn('Open settings', () => android.openNotifySettings(), true) : null,
      perm !== 'denied' && !working ? btn('Turn on', turnOn, true) : null,
      working ? btn('Show me one', () => android.testReminder(store.streak().current)) : null,
      working ? btn('Turn off', () => { store.setSetting('reminder', false); drawAndroid(box); }) : null));
  onAndroid('resume', () => { if (box.isConnected) drawAndroid(box); else onAndroid('resume', null); }); // back from the settings
}

async function draw(box) {
  if (android) { await drawAndroid(box); return; }
  const buttons = [...box.querySelectorAll('button, select')];
  for (const b of buttons) b.disabled = true;
  const busy = setTimeout(() => {
    const line = box.querySelector('.rem-step .rem-text > span');
    if (line) line.textContent = 'Connecting… the first time can take half a minute.';
  }, 300);
  const { status, code } = await phoneStatus();
  clearTimeout(busy);
  const btn = (label, onclick, main = false) => h('button', { type: 'button', class: `btn me-small-btn${main ? ' btn-primary' : ''}`, onclick }, label);
  const turnOn = async () => {
    if (Notification.permission === 'default') await Notification.requestPermission();
    if (Notification.permission === 'granted') { store.setSetting('reminder', true); periodicCheck(true).catch(() => {}); }
    await draw(box);
  };
  const actions = {
    ask: () => [btn('Turn on', turnOn, true)],
    off: () => [btn('Turn on', turnOn, true)],
    error: () => [btn('Try again', () => draw(box), true)],
    copy: () => [btn('Copy code', async () => { await copyCode(code); await draw(box); }, true), btn('Send a test', testNotification)],
    waiting: () => [btn('Copy code again', () => copyCode(code)), btn('Send a test', testNotification)],
    connected: () => [btn('Copy code again', () => copyCode(code)), btn('Send a test', testNotification)],
  }[status];

  const pick = h('select', { class: 'rem-time', 'aria-label': 'Reminder time' }, HOURS.map((x) => h('option', { value: String(x) }, time(x))));
  pick.value = String(store.settings().reminderHour);
  pick.addEventListener('change', () => { store.setSetting('reminderHour', Number(pick.value)); draw(box); });

  clear(box).append(
    h('label', { class: 'rem-when' }, h('strong', null, 'Remind me at'), pick),
    step('🔔', 'Phone notification', phoneText(status), ...(actions ? actions() : [])),
    step('📅', 'Or a calendar alarm', 'Rings every day, even if you have practised. After saving, check that its alert is on.',
      h('a', { class: 'btn me-small-btn', target: '_blank', rel: 'noopener', href: calendarLink(store.settings().reminderHour) }, 'Add to calendar')));
  if (store.settings().reminder) {
    box.append(h('button', {
      type: 'button', class: 'btn btn-ghost btn-wide', onclick: async () => {
        store.setSetting('reminder', false);
        store.setFlag('pushTodo', false);
        try {
          const reg = await registration();
          const sub = reg && await reg.pushManager.getSubscription();
          if (sub) await sub.unsubscribe();
          await periodicCheck(false);
        } catch { /* already gone */ }
        await draw(box);
        toast('Phone reminders are off. A calendar alarm is removed in your calendar app.', { ms: 4500 });
      },
    }, 'Turn off phone reminders'));
  }
}

export function openReminders() {
  store.setFlag('reminderSeen', true);
  const box = h('div', { class: 'rem' }, h('p', { class: 'x-note' }, 'One moment…'));
  sheet({ title: 'Daily reminder', content: box });
  draw(box).catch(() => { clear(box).append(h('p', { class: 'x-note' }, 'Reminders are not available in this browser.')); });
}

/** Card for the Me screen and the lesson results. */
export function reminderCard() {
  const on = store.settings().reminder;
  return h('button', { type: 'button', class: 'action-card rem-card', onclick: openReminders },
    h('span', { class: 'action-icon', 'aria-hidden': 'true' }, '🔔'),
    h('span', { class: 'action-text' },
      h('span', { class: 'action-title' }, 'Daily reminder'),
      h('span', { class: 'action-sub' }, reminderTodo() ? 'One step left · copy your code' : on ? `On · around ${time(store.settings().reminderHour)}` : 'Never lose your streak · set it up')),
    h('span', { class: 'gr-go', 'aria-hidden': 'true' }, '›'));
}
