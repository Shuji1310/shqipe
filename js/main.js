// Boot + hash router + tab bar.
import * as store from './store.js';
import { loadCourse } from './content.js';
import { voicesReady, stopSpeaking } from './audio.js';
import { h, clear, mascot, closeSheets, sheetOpen, toast } from './ui.js';
import { startReminders } from './reminders.js';
import { android } from './native.js';
import home from './screens/home.js';
import { ROUND } from './screens/review.js';
import unit from './screens/unit.js';
import { lessonScreen, checkpointScreen } from './screens/lesson.js';

const screens = new Map();
const IMMERSIVE = new Set(['lesson', 'checkpoint', 'story', 'game']);
const TABS = [
  { name: 'home', hash: '#/', label: 'Learn', icon: '🗺️', also: ['unit'] },
  { name: 'review', hash: '#/review', label: 'Practice', icon: '🔁', also: ['speak', 'verbs'] },
  { name: 'words', hash: '#/words', label: 'Look up', icon: '📖', also: ['grammar', 'alphabet', 'phrasebook'] },
  { name: 'profile', hash: '#/profile', label: 'Me', icon: '🦅', also: [] },
];

let booted = false;
let current = null; // { name, screen, placeholder }
let view = null;
let tabbar = null;

// History bookkeeping. Every history entry is stamped (history.state) with the hash of the
// entry before it, so "leave this lesson" can go back instead of stacking a second copy of
// the unit page — two entries with the same hash make a Back press that does nothing.
let shownDay = null;    // the day the screen was drawn: "safe for today" is only true until midnight
let shownHash = null;   // hash of the route on screen
let cameFrom = null;    // hash of the history entry before it (null: unknown / first page)
let inherit;            // set by a replacing navigation: the new entry keeps the old entry's predecessor
let navSeq = 0;         // counts navigations started by the app (cancels a pending leave question)
let passNext = false;   // the learner confirmed leaving: let the next route change through

const hashNow = () => location.hash || '#/';
const toHash = (hash) => {
  const target = String(hash || '#/');
  return target.startsWith('#') ? target : `#${target.startsWith('/') ? '' : '/'}${target}`;
};

function stamp(from) {
  try { history.replaceState({ shqipe: 1, from }, ''); } catch { /* file:// or a locked-down browser */ }
}
function stamped() {
  try { return history.state && history.state.shqipe === 1 ? history.state : null; } catch { return null; }
}

/**
 * Register a screen for the first path segment of the hash ('review' handles #/review and #/review/…).
 * screen = { render(container, params), destroy?(), canLeave?(), tabbar?: boolean }
 * canLeave() guards the Back button while something would be lost: return true to let the
 * route change, or a Promise<boolean> (a question to the learner) to hold it until answered.
 * params = { name, id, parts, hash }   e.g. #/grammar/u03l2 -> { name:'grammar', id:'u03l2', parts:['u03l2'] }
 */
export function registerScreen(name, screen) {
  if (!name || !screen || typeof screen.render !== 'function') return;
  screens.set(name, screen);
  if (booted && current && current.placeholder && current.name === name) render();
}

/** Go to a hash route, e.g. navigate('#/unit/u03'). {replace:true} keeps it out of the history. */
export function navigate(hash, { replace = false } = {}) {
  const target = toHash(hash);
  navSeq++;
  if (target === hashNow()) { render(); return; }
  if (replace) { inherit = cameFrom; location.replace(target); } else location.hash = target;
}

/**
 * Leave a lesson / checkpoint / story for the page it belongs to (its unit page).
 * Opened from that page → go back to it; opened from elsewhere (home, a deep link) → take its place.
 */
export function leaveTo(hash) {
  const target = toHash(hash);
  if (target === cameFrom && target !== hashNow()) { navSeq++; history.back(); }
  else navigate(target, { replace: true });
}

/** The route currently shown: { name, id, parts, hash } */
export function currentRoute() { return parseHash(location.hash); }

function parseHash(hash) {
  const parts = String(hash || '').replace(/^#\/?/, '').split('/').filter(Boolean).map((p) => {
    try { return decodeURIComponent(p); } catch { return p; }
  });
  const name = parts[0] || 'home';
  return { name, id: parts[1] || '', parts: parts.slice(1), hash: hash || '#/' };
}

function placeholderScreen(name) {
  return {
    render(container) {
      container.append(h('div', { class: 'empty-state' },
        mascot('thinking', 120),
        h('h1', null, 'Still being painted'),
        h('p', null, `Shqipe has not finished the “${name}” corner of the map yet. Come back soon!`),
        h('a', { class: 'btn btn-primary', href: '#/' }, 'Back to the lessons')));
    },
  };
}

function render() {
  if (!booted) return;
  passNext = false;
  shownDay = store.dayKey();
  const route = parseHash(location.hash);
  const hash = hashNow();
  if (hash !== shownHash) {
    const mark = stamped();
    if (mark) cameFrom = mark.from ?? null; // an entry we have been on before (back, forward, reload)
    else { cameFrom = inherit !== undefined ? inherit : shownHash; stamp(cameFrom); }
    shownHash = hash;
  }
  inherit = undefined;
  if (current && current.screen.destroy) {
    try { current.screen.destroy(); } catch (e) { console.error(e); }
  }
  closeSheets();
  stopSpeaking();

  const known = screens.get(route.name);
  const screen = known || placeholderScreen(route.name);
  current = { name: route.name, screen, placeholder: !known };

  const hideTabs = screen.tabbar === false || (screen.tabbar !== true && IMMERSIVE.has(route.name));
  document.body.dataset.route = route.name;
  document.body.classList.toggle('no-tabbar', hideTabs);
  try { updateTabs(route.name); } catch (e) { console.error(e); } // a store error must never block the screen

  const container = h('div', { class: `screen screen-${route.name}` });
  clear(view).append(container);
  window.scrollTo(0, 0);
  try {
    const out = screen.render(container, route);
    if (out && typeof out.catch === 'function') out.catch((e) => showError(container, e));
  } catch (e) {
    showError(container, e);
  }
}

/** Another open copy has saved progress, or the app is back in front and the day may have changed. */
function catchUp() {
  if (!booted) return;
  if (store.refresh()) shownDay = null; // what is on screen is out of date
  if (document.hidden || shownDay === store.dayKey()) return;
  updateBadge();
  // a running lesson or an open sheet stays as it is; the next screen is drawn fresh anyway
  if (!document.body.classList.contains('no-tabbar') && !sheetOpen()) render();
}

function showError(container, error) {
  console.error(error);
  clear(container).append(h('div', { class: 'empty-state' },
    mascot('sad', 120),
    h('h1', null, 'Something tripped'),
    h('p', null, 'This page could not be shown. Your progress is safe.'),
    h('a', { class: 'btn btn-primary', href: '#/' }, 'Back to the lessons')));
}

/** Route changes made by the browser: links, Back / Forward, the address bar. */
function onHashChange() {
  const target = hashNow();
  if (target === shownHash) {
    // the hash was put back after a held Back press (below): nothing to draw
    if (!stamped()) stamp(cameFrom);
    return;
  }
  const screen = current && current.screen;
  let verdict = true;
  if (!passNext && screen && typeof screen.canLeave === 'function') {
    try { verdict = screen.canLeave(); } catch (e) { console.error(e); }
  }
  if (!verdict || typeof verdict.then !== 'function') { render(); return; }

  // A running session: stay on it and ask first. Putting the hash back after a Back press
  // rebuilds exactly the history there was (…, previous page, session).
  const stay = shownHash;
  const seq = ++navSeq;
  location.hash = stay;
  verdict.then((leave) => {
    if (!leave || seq !== navSeq || hashNow() !== stay) return;
    passNext = true;
    if (target === cameFrom) history.back(); else location.hash = target;
  }, () => {});
}

/**
 * iOS Safari lays the on-screen keyboard over the page instead of resizing it, which hides
 * the Check button. Give the session layout the height that is really visible (--vvh).
 */
function trackKeyboard() {
  const vv = window.visualViewport;
  if (!vv) return;
  const root = document.documentElement;
  const update = () => {
    const visible = vv.height * vv.scale; // pinch zoom is not a keyboard
    const covered = window.innerHeight - visible > 120;
    if (covered) root.style.setProperty('--vvh', `${Math.round(visible)}px`); else root.style.removeProperty('--vvh');
    root.classList.toggle('keyboard-open', covered);
    if (covered && document.body.classList.contains('no-tabbar')) window.scrollTo(0, 0);
  };
  vv.addEventListener('resize', update);
  update();
}

// ---------- tab bar ----------
function buildTabs() {
  clear(tabbar);
  for (const t of TABS) {
    tabbar.append(h('a', { class: 'tab', href: t.hash, dataset: { tab: t.name } },
      h('span', { class: 'tab-icon', 'aria-hidden': 'true' }, t.icon),
      h('span', { class: 'tab-label' }, t.label),
      t.name === 'review' ? h('span', { class: 'tab-badge', hidden: true }) : null));
  }
}

function updateTabs(routeName) {
  for (const a of tabbar.querySelectorAll('.tab')) {
    const t = TABS.find((x) => x.name === a.dataset.tab);
    const active = t.name === routeName || t.also.includes(routeName);
    a.classList.toggle('active', active);
    if (active) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  }
  updateBadge();
}

function updateBadge() {
  const badge = tabbar.querySelector('.tab-badge');
  if (!badge) return;
  const review = store.todayPlan().find((s) => s.kind === 'review' && !s.done);
  const due = review ? Math.min(review.due, ROUND) : 0; // one round a day is the plan
  badge.hidden = due === 0;
  badge.textContent = String(due);
  badge.setAttribute('aria-label', `${due} to review`);
}

// ---------- theme ----------
const darkQuery = typeof matchMedia === 'function' ? matchMedia('(prefers-color-scheme: dark)') : null;

/** Sets <html data-theme="light|dark"> (auto is resolved) and data-theme-pref to the chosen setting. */
export function applyTheme() {
  const pref = store.settings().theme;
  const resolved = pref === 'auto' ? (darkQuery && darkQuery.matches ? 'dark' : 'light') : pref;
  const root = document.documentElement;
  root.dataset.theme = resolved;
  root.dataset.themePref = pref;
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', resolved === 'dark' ? '#17151a' : '#fbf6ee');
}

// ---------- updates ----------
/** Tell the learner when a new version has been downloaded; one tap starts it. */
function watchUpdates() {
  const sw = navigator.serviceWorker;
  let hadVersion = !!sw.controller; // the very first install is not an update
  sw.addEventListener('controllerchange', () => {
    if (!hadVersion) { hadVersion = true; return; }
    if (document.querySelector('.update-bar')) return;
    document.body.append(h('div', { class: 'update-bar', role: 'status' },
      h('span', null, 'A new version is ready.'),
      h('button', { type: 'button', class: 'btn me-small-btn', onclick: () => location.reload() }, 'Update now')));
  });
  // updateViaCache: version.js must be compared with the server, not with the browser's cache
  sw.register(new URL('../sw.js', import.meta.url), { updateViaCache: 'none' }).then((reg) => {
    document.addEventListener('visibilitychange', () => { if (!document.hidden) reg.update().catch(() => {}); });
  }, () => {});
}

function announceVersion() {
  const v = self.SHQIPE_VERSION;
  if (!v || store.getFlag('version') === v) return;
  if (store.getState().xp > 0) toast(`Updated to version ${v}`, { ms: 4000 });
  store.setFlag('version', v);
}

// ---------- boot ----------
async function boot() {
  view = document.getElementById('view');
  tabbar = document.getElementById('tabbar');
  applyTheme();
  buildTabs();
  if (darkQuery) darkQuery.addEventListener('change', applyTheme);
  store.onChange(() => { applyTheme(); try { updateBadge(); } catch (e) { console.error(e); } });
  trackKeyboard();

  registerScreen('home', home);
  registerScreen('unit', unit);
  registerScreen('lesson', lessonScreen);
  registerScreen('checkpoint', checkpointScreen);

  await Promise.all([
    loadCourse(),
    voicesReady().then((ok) => document.documentElement.classList.toggle('no-sq-voice', !ok)),
    // Extra screens are optional: the core works alone.
    import('./screens/extras.js').catch((e) => { console.info('Shqipe: extra screens not loaded.', e && e.message); }),
  ]);

  booted = true;
  window.addEventListener('hashchange', onHashChange);
  document.addEventListener('visibilitychange', catchUp);
  for (const type of ['focus', 'pageshow', 'storage']) window.addEventListener(type, catchUp);
  if (android) window.addEventListener('shqipe-android', (e) => { if (e.detail && e.detail.type === 'resume') catchUp(); });
  render();

  if (!android && 'serviceWorker' in navigator && /^https?:$/.test(location.protocol)) {
    watchUpdates();
  }
  announceVersion();
  if (store.loadFailed()) toast('Your saved progress could not be read. A copy is kept: see Backup on the Me screen.', { ms: 9000 });
  startReminders();
  // ask the browser not to clear the progress when storage runs low
  if (store.getState().xp > 0 && navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot, { once: true });
  else boot();
}
