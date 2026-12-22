// Daily streak reminder. Two ways, because a web app without a server cannot wake every phone:
//  1. Android (installed app): the browser runs a background check about once a day, and the
//     service worker notifies only when nothing was learned yet that day.
//  2. Any phone: a daily event in the phone's own calendar, at the exact time.
import * as store from './store.js';
import { h, clear, sheet, toast } from './ui.js';

const core = () => self.ShqipeReminder;
const HOURS = Array.from({ length: 16 }, (_, i) => i + 7); // 7:00 … 22:00, one .ics file each in reminders/
const time = (hour) => `${String(hour).padStart(2, '0')}:00`;
const isIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

/** Can this browser check in the background at all? */
const canCheck = () => 'serviceWorker' in navigator && 'Notification' in window
  && 'ServiceWorkerRegistration' in window && 'periodicSync' in ServiceWorkerRegistration.prototype;

function registration() {
  if (!('serviceWorker' in navigator)) return Promise.resolve(null);
  return Promise.race([navigator.serviceWorker.ready, new Promise((r) => { setTimeout(r, 3000, null); })]);
}

/** Hand the service worker what it needs to know; it cannot read localStorage. */
async function writeState() {
  if (!('caches' in window) || !core()) return;
  const cache = await caches.open(core().CACHE);
  const url = new URL(core().KEY, document.baseURI).href;
  const old = await cache.match(url).then((r) => (r ? r.json() : {})).catch(() => ({}));
  const s = store.getState().streak;
  const next = { on: !!store.settings().reminder, streak: s.current, last: s.last, notified: old.notified || null };
  await cache.put(url, new Response(JSON.stringify(next), { headers: { 'Content-Type': 'application/json' } }));
}

/** -> 'on' | 'blocked' | 'ask' | 'install' | 'unsupported' */
async function backgroundStatus() {
  if (!canCheck()) return 'unsupported';
  if (Notification.permission === 'denied') return 'blocked';
  if (Notification.permission !== 'granted') return 'ask';
  try {
    const p = await navigator.permissions.query({ name: 'periodic-background-sync' });
    if (p.state !== 'granted') return 'install';
    const reg = await registration();
    if (!reg) return 'install';
    await reg.periodicSync.register(core().TAG, { minInterval: 12 * 3600 * 1000 });
    return 'on';
  } catch { return 'install'; }
}

/** Keep the service worker up to date. Called at start-up and after every change of progress. */
export async function syncReminder() {
  try {
    await writeState();
    if (store.settings().reminder) await backgroundStatus();
    else if (canCheck()) {
      const reg = await navigator.serviceWorker.getRegistration();
      if (reg) await reg.periodicSync.unregister(core().TAG);
    }
  } catch { /* reminders are a bonus: never disturb the app */ }
}

let timer = null;
export function startReminders() {
  syncReminder();
  store.onChange(() => { clearTimeout(timer); timer = setTimeout(syncReminder, 400); });
}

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

const PHONE_TEXT = {
  on: 'On. Your phone checks about once a day and only reminds you if you have not practised. It picks the moment itself and can skip a day.',
  ask: 'Reminds you only on days you have not practised yet.',
  blocked: 'Blocked in your phone settings. Allow notifications for Shqipe there, then come back.',
  install: 'Not active yet. This works once Shqipe is installed on your home screen and you have used it for a few days.',
  unsupported: 'This phone does not let the app send reminders by itself. Use the calendar below.',
};

function step(icon, title, text, action) {
  return h('div', { class: 'rem-step' },
    h('span', { class: 'rem-icon', 'aria-hidden': 'true' }, icon),
    h('div', { class: 'rem-text' }, h('strong', null, title), h('span', null, text), action));
}

async function draw(box) {
  const s = store.settings();
  const status = await backgroundStatus();
  const phoneBtn = status === 'ask'
    ? h('button', { type: 'button', class: 'btn btn-primary me-small-btn', onclick: async () => { await Notification.requestPermission(); store.setSetting('reminder', true); await draw(box); } }, 'Allow notifications')
    : status === 'on' || status === 'install'
      ? h('button', { type: 'button', class: 'btn me-small-btn', onclick: testNotification }, 'Send a test')
      : null;
  const link = h('a', { class: `btn me-small-btn${status === 'unsupported' ? ' btn-primary' : ''}`, target: '_blank', rel: 'noopener', href: calendarLink(s.reminderHour) }, 'Add to calendar');
  const pick = h('select', { class: 'rem-time', 'aria-label': 'Reminder time' }, HOURS.map((x) => h('option', { value: String(x) }, time(x))));
  pick.value = String(s.reminderHour);
  pick.addEventListener('change', () => { store.setSetting('reminderHour', Number(pick.value)); link.href = calendarLink(Number(pick.value)); });

  clear(box).append(
    step('🔔', 'Phone notification', PHONE_TEXT[status], phoneBtn),
    step('📅', 'Calendar alarm', 'A daily event at the time you choose. Pick the time, add it and save. Check there that its alert is switched on.',
      h('div', { class: 'rem-row' }, pick, link)));
  if (s.reminder) {
    box.append(h('button', {
      type: 'button', class: 'btn btn-ghost btn-wide', onclick: async () => {
        store.setSetting('reminder', false);
        await draw(box);
        toast('Phone reminders are off. Remove the calendar alarm in your calendar app.', { ms: 4500 });
      },
    }, 'Turn off phone reminders'));
  } else if (status === 'on' || status === 'install') {
    box.append(h('button', {
      type: 'button', class: 'btn btn-primary btn-wide', onclick: async () => { store.setSetting('reminder', true); await draw(box); },
    }, 'Turn on phone reminders'));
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
      h('span', { class: 'action-sub' }, on ? 'Phone reminders on · tap to change' : 'Never lose your streak · set it up')),
    h('span', { class: 'gr-go', 'aria-hidden': 'true' }, '›'));
}
