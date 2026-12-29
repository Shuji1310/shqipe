// Me: level, streak calendar, stats, achievements, postcards, settings, voice, backup, install.
import * as store from '../store.js';
import { units } from '../content.js';
import { h, clear, mascot, toast, confirmDialog, sheet, safeColor, inkOn, versionFooter, noSound } from '../ui.js';
import { canSpeak, speak, sfx, hasRecordedVoice, allClipUrls } from '../audio.js';
import { navigate } from '../main.js';
import { reminderCard } from '../reminders.js';
import { canRecognise } from '../speech.js';
import { android, saveFile } from '../native.js';
import { postcard } from './unit.js';
import { bestScore } from './game.js';

const LEVELS = [
  [0, 'Turist', 'Tourist'], [60, 'Udhëtar', 'Traveller'], [200, 'Mysafir', 'Guest'],
  [500, 'Mik', 'Friend'], [1000, 'Vendas', 'Local'], [2000, 'Shqiponjë', 'Eagle'],
];
const DAY = 86400000;

// The browser offers "install" only once, early: keep the event until the learner asks for it.
let installEvent = null;
let onInstallChange = null;
if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installEvent = e; if (onInstallChange) onInstallChange(); });
  window.addEventListener('appinstalled', () => { installEvent = null; if (onInstallChange) onInstallChange(); });
}

export function levelFor(xp) {
  let i = 0;
  while (i < LEVELS.length - 1 && xp >= LEVELS[i + 1][0]) i += 1;
  const next = LEVELS[i + 1] || null;
  return {
    n: i + 1, sq: LEVELS[i][1], en: LEVELS[i][2], next,
    fraction: next ? (xp - LEVELS[i][0]) / (next[0] - LEVELS[i][0]) : 1,
  };
}

function seg(label, options, current, onPick) {
  const group = h('div', { class: 'me-seg', role: 'group', 'aria-label': label });
  for (const [value, text] of options) {
    group.append(h('button', {
      type: 'button', class: 'me-seg-btn', 'aria-pressed': String(value === current),
      onclick: (e) => {
        for (const b of group.children) b.setAttribute('aria-pressed', String(b === e.currentTarget));
        onPick(value);
      },
    }, text));
  }
  return group;
}

function row(title, sub, control) {
  return h('div', { class: 'me-row' },
    h('div', { class: 'me-row-text' }, h('span', { class: 'me-row-title' }, title), sub ? h('span', { class: 'me-row-sub' }, sub) : null),
    control);
}

function hero() {
  const xp = store.getState().xp;
  const lvl = levelFor(xp);
  const s = store.streak();
  return h('section', { class: 'me-hero' },
    h('div', { class: 'me-hero-top' },
      h('span', { class: 'me-avatar' }, mascot(s.doneToday ? 'happy' : 'idle', 84)),
      h('div', { class: 'me-hero-text' },
        h('span', { class: 'me-level-kicker' }, `Level ${lvl.n} · ${lvl.en}`),
        h('span', { class: 'me-level', lang: 'sq' }, lvl.sq),
        h('span', { class: 'me-xp' }, `${xp} XP`))),
    h('div', { class: 'me-level-bar', role: 'img', 'aria-label': lvl.next ? `${lvl.next[0] - xp} XP to the next level` : 'Top level reached' },
      h('span', { style: { width: `${Math.round(Math.max(0, Math.min(1, lvl.fraction)) * 100)}%` } })),
    h('p', { class: 'me-level-next' }, lvl.next ? `${lvl.next[0] - xp} XP to “${lvl.next[1]}” (${lvl.next[2]})` : 'Top level reached. Fluturo, shqiponjë!'));
}

function calendar() {
  const s = store.streak();
  const goal = store.dailyGoal();
  const days = store.getState().days || {};
  const today = new Date();
  today.setHours(12, 0, 0, 0);
  const monday = new Date(today.getTime() - ((today.getDay() + 6) % 7) * DAY - 28 * DAY);
  const todayKey = store.dayKey(today.getTime());
  const cells = [];
  for (let i = 0; i < 35; i++) {
    const d = new Date(monday.getTime() + i * DAY);
    const key = store.dayKey(d.getTime());
    const xp = Number(days[key]) || 0;
    const future = d.getTime() > today.getTime();
    cells.push(h('span', {
      class: `me-day${xp > 0 ? ' hit' : ''}${xp >= goal.target ? ' goal' : ''}${key === todayKey ? ' today' : ''}${future ? ' future' : ''}`,
      title: `${key}: ${xp} XP`,
    }, String(d.getDate())));
  }
  return h('section', { class: 'me-card' },
    h('div', { class: 'me-streak' },
      h('div', { class: `me-streak-now${s.doneToday ? ' lit' : ''}` },
        h('span', { class: 'me-flame', 'aria-hidden': 'true' }, '🔥'),
        h('span', { class: 'me-streak-num' }, String(s.current)),
        h('span', { class: 'me-streak-label' }, s.current === 1 ? 'day streak' : 'day streak')),
      h('div', { class: 'me-streak-side' },
        h('span', null, `Best: ${s.best} ${s.best === 1 ? 'day' : 'days'}`),
        h('span', null, goal.today >= goal.target ? `Today: ${goal.today} XP · goal reached` : `Today: ${goal.today} / ${goal.target} XP`))),
    h('div', { class: 'me-cal', role: 'img', 'aria-label': `Last five weeks. Current streak ${s.current} days.` },
      ['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((d) => h('span', { class: 'me-dow' }, d)),
      cells),
    h('p', { class: 'me-cal-key' },
      h('span', { class: 'me-day hit me-key' }), ' learned ',
      h('span', { class: 'me-day hit goal me-key' }), ' daily goal reached'));
}

function stats() {
  const state = store.getState();
  const lessons = Object.values(state.lessons || {});
  const acc = lessons.length ? Math.round((lessons.reduce((n, l) => n + (Number(l.best) || 0), 0) / lessons.length) * 100) : null;
  const tile = (value, label) => h('div', { class: 'tile me-tile' }, h('span', { class: 'tile-value' }, value), h('span', { class: 'tile-label' }, label));
  return h('div', { class: 'tiles me-tiles' },
    tile(String(lessons.length), 'lessons'),
    tile(String(store.knownWords().length), 'words'),
    tile(acc == null ? '—' : `${acc}%`, 'accuracy'),
    tile(String(Object.keys(state.stories || {}).length), 'stories'),
    tile(String((state.counts && state.counts.reviews) || 0), 'reviews'),
    tile(bestScore() ? String(bestScore()) : '—', 'best game'));
}

function achievements() {
  const list = store.achievements();
  const earned = list.filter((a) => a.earned).length;
  return [
    h('h2', { class: 'section-title' }, 'Achievements ', h('span', { class: 'me-count' }, `${earned} / ${list.length}`)),
    h('ul', { class: 'me-badges' }, list.map((a) => h('li', null, h('button', {
      type: 'button', class: `me-badge${a.earned ? ' earned' : ''}`,
      'aria-label': `${a.title}: ${a.desc} ${a.earned ? 'Earned.' : 'Not earned yet.'}`,
      onclick: () => toast(`${a.emoji} ${a.title} — ${a.desc}${a.earned ? ' ✓' : ''}`),
    },
      h('span', { class: 'me-badge-emoji', 'aria-hidden': 'true' }, a.earned ? a.emoji : '🔒'),
      h('span', { class: 'me-badge-title' }, a.title))))),
  ];
}

function postcards() {
  const all = units();
  const got = all.filter((u) => !u.missing && store.isUnitPassed(u.id));
  const out = [
    h('h2', { class: 'section-title' }, 'Postcards ', h('span', { class: 'me-count' }, `${got.length} / ${all.length}`)),
    h('div', { class: 'me-stamps', 'aria-hidden': 'true' }, all.map((u) => {
      const on = got.includes(u);
      const color = safeColor(u.color);
      return h('span', { class: `me-stamp${on ? ' on' : ''}`, style: on ? { '--unit': color, '--unit-ink': inkOn(color) } : null, title: u.place }, on ? (u.emoji || '📮') : '?');
    })),
  ];
  if (!got.length) {
    out.push(h('p', { class: 'x-note' }, 'Pass the test of a stop and the postcard of that place lands here, with a true story about it.'));
  } else {
    out.push(h('div', { class: 'me-postcards' }, got.map((u) => postcard(u, { collected: true })).filter(Boolean)));
  }
  return out;
}

function settingsCard() {
  const s = store.settings();
  const speeds = [[0.75, 'Slow'], [1, 'Normal'], [1.25, 'Fast']];
  const speedNow = speeds.reduce((best, x) => (Math.abs(x[0] - s.audioSpeed) < Math.abs(best - s.audioSpeed) ? x[0] : best), 1);
  const goals = [[10, '10'], [20, '20'], [30, '30'], [50, '50']];
  const goalNow = goals.some((g) => g[0] === s.dailyTarget) ? s.dailyTarget : null;
  return h('section', { class: 'me-card me-settings' },
    row('Theme', 'Auto follows your phone', seg('Theme', [['auto', 'Auto'], ['light', 'Light'], ['dark', 'Dark']], s.theme, (v) => store.setSetting('theme', v))),
    row('Sound effects', 'Dings, taps and fanfares', seg('Sound effects', [[true, 'On'], [false, 'Off']], !!s.sound, (v) => { store.setSetting('sound', v); if (v) sfx.correct(); })),
    row('Speech speed', 'How fast Albanian is read out', seg('Speech speed', speeds, speedNow, (v) => { store.setSetting('audioSpeed', v); speak('Mirëdita!'); })),
    canRecognise() ? row('Speaking in lessons', 'Two sentences to say out loud', seg('Speaking in lessons', [[true, 'On'], [false, 'Off']], !!s.speaking, (v) => store.setSetting('speaking', v))) : null,
    row('Daily goal', goalNow ? 'XP per day' : `XP per day (now ${s.dailyTarget})`, seg('Daily goal', goals, goalNow, (v) => { store.setSetting('dailyTarget', v); toast(`Daily goal: ${v} XP. ${v >= 30 ? 'Ambitious!' : 'Steady wins.'}`); })));
}

/** How many of the clips are really on this device. */
async function savedClips() {
  try {
    const have = new Set((await (await caches.open(self.SHQIPE_AUDIO_CACHE)).keys()).map((r) => r.url));
    return allClipUrls().filter((u) => have.has(u)).length;
  } catch { return 0; }
}

/** Fetch every clip once so the service worker keeps it for offline use. */
async function saveAllAudio(btn) {
  if (!navigator.serviceWorker.controller) { toast('Close Shqipe, open it again and tap Save once more.', { ms: 4000 }); return; }
  const urls = allClipUrls();
  const total = urls.length;
  let done = 0;
  let failed = 0;
  btn.disabled = true;
  const next = async () => {
    while (urls.length) {
      const url = urls.pop();
      try { const r = await fetch(url); if (!r.ok) failed += 1; else await r.arrayBuffer(); } catch { failed += 1; }
      done += 1;
      if (done % 20 === 0) btn.textContent = `${Math.round((done / (done + urls.length)) * 100)} %`;
    }
  };
  await Promise.all(Array.from({ length: 6 }, next));
  btn.disabled = false;
  if (failed) { btn.textContent = 'Try again'; toast(`${failed} clips could not be saved. Check your connection and try again.`); return; }
  const missing = total - await savedClips(); // a full phone downloads a clip but cannot keep it
  if (missing > 0) { btn.textContent = 'Try again'; toast(`${missing} clips did not fit. Make some space on your phone and try again.`, { ms: 5000 }); return; }
  btn.textContent = '✓ Saved';
  toast('All audio is saved on this device.');
}

function voiceCard() {
  if (hasRecordedVoice()) {
    const offline = !android && 'serviceWorker' in navigator && window.isSecureContext;
    const saveBtn = h('button', { type: 'button', class: 'btn me-small-btn' }, '⬇ Save');
    if (offline) savedClips().then((n) => { if (n >= allClipUrls().length && !saveBtn.disabled) saveBtn.textContent = '✓ Saved'; });
    saveBtn.addEventListener('click', () => saveAllAudio(saveBtn));
    return h('section', { class: 'me-card me-voice ok me-voice-rec' },
      h('span', { class: 'me-voice-icon', 'aria-hidden': 'true' }, '🔊'),
      h('div', { class: 'me-voice-text' },
        h('strong', null, 'Natural Albanian voices'),
        h('span', null, 'Aoede reads the lessons; Charon plays the men in the stories. Both are computer voices made with Google Gemini.'),
        h('div', { class: 'me-voice-btns' },
          h('button', { type: 'button', class: 'btn me-small-btn', onclick: () => speak('Mirëdita! Unë jam Shqipe.', { onFail: noSound }) }, '▶ Aoede'),
          h('button', { type: 'button', class: 'btn me-small-btn', onclick: () => speak('Mirëdita! Unë jam Shqipe.', { who: 'i', onFail: noSound }) }, '▶ Charon')),
        offline ? h('div', { class: 'me-voice-offline' },
          h('span', null, 'Audio you have heard works offline. Save all of it (about 18 MB) to learn anywhere.'),
          saveBtn) : null));
  }
  if (canSpeak()) {
    return h('section', { class: 'me-card me-voice ok' },
      h('span', { class: 'me-voice-icon', 'aria-hidden': 'true' }, '🔊'),
      h('div', { class: 'me-voice-text' },
        h('strong', null, 'Albanian voice found'),
        h('span', null, 'Words and sentences can be read out loud.')),
      h('button', { type: 'button', class: 'btn me-small-btn', onclick: () => speak('Mirëdita! Unë jam Shqipe.') }, 'Test'));
  }
  return h('section', { class: 'me-card me-voice' },
    h('span', { class: 'me-voice-icon', 'aria-hidden': 'true' }, '🔇'),
    h('div', { class: 'me-voice-text' },
      h('strong', null, 'No Albanian voice on this device'),
      h('span', null, 'Everything still works: listening tasks turn into reading tasks, and every word shows how to say it.'),
      h('details', { class: 'me-howto' },
        h('summary', null, 'How to add a voice'),
        h('p', null, h('strong', null, 'Android: '), 'Settings → System → Languages & input → Text-to-speech output → the ⚙ next to the Google engine → Install voice data → Albanian. Then close and reopen Shqipe.'),
        h('p', null, h('strong', null, 'iPhone / iPad: '), 'Settings → Accessibility → Spoken Content → Voices. If Albanian is not in that list, your iOS version has no Albanian voice yet, and the app stays in reading mode.'),
        h('p', null, h('strong', null, 'Computer: '), 'Microsoft Edge brings online Albanian voices; Chrome uses the voices installed in your system.'))));
}

function installCard() {
  const card = h('section', { class: 'me-card me-install' });
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent || '' : '';
  const ios = /iphone|ipad|ipod/i.test(ua) || (typeof navigator !== 'undefined' && navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const standalone = (typeof matchMedia === 'function' && matchMedia('(display-mode: standalone)').matches) || (typeof navigator !== 'undefined' && navigator.standalone === true);
  const secure = typeof window !== 'undefined' && window.isSecureContext && /^https?:$/.test(location.protocol) && 'serviceWorker' in navigator;

  const draw = () => {
    clear(card);
    const text = h('div', { class: 'me-voice-text' });
    card.append(h('span', { class: 'me-voice-icon', 'aria-hidden': 'true' }, '📲'), text);
    if (standalone) {
      text.append(h('strong', null, 'Installed'), h('span', null, 'Shqipe runs as an app on this device and works offline.'));
    } else if (installEvent) {
      text.append(h('strong', null, 'Install on your phone'), h('span', null, 'Puts Shqipe on your home screen, full screen and offline.'));
      card.append(h('button', {
        type: 'button', class: 'btn btn-primary me-small-btn',
        onclick: async () => {
          const ev = installEvent;
          if (!ev) return;
          installEvent = null;
          try { ev.prompt(); await ev.userChoice; } catch { /* dismissed */ }
          draw();
        },
      }, 'Install'));
    } else if (ios) {
      text.append(h('strong', null, 'Install on your iPhone'),
        h('span', null, 'In Safari tap the Share button (the square with the arrow), then “Add to Home Screen”.'));
    } else if (!secure) {
      text.append(h('strong', null, 'Install on your phone'),
        h('span', null, 'Installing and offline use need the app to be opened from an https:// address. Once it is hosted there, your browser menu shows “Install app” or “Add to Home screen”.'));
    } else {
      text.append(h('strong', null, 'Install on your phone'),
        h('span', null, 'Open your browser menu (⋮) and choose “Install app” or “Add to Home screen”. After that Shqipe opens full screen and works offline.'));
    }
  };
  onInstallChange = draw;
  draw();
  return card;
}

function download(name, text) {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  const a = h('a', { href: url, download: name, hidden: true });
  document.body.append(a);
  a.click();
  setTimeout(() => { a.remove(); URL.revokeObjectURL(url); }, 1000);
}

async function copyText(text) {
  try {
    if (navigator.clipboard && window.isSecureContext) { await navigator.clipboard.writeText(text); return true; }
  } catch { /* fall through */ }
  const ta = h('textarea', { class: 'me-offscreen', readonly: true });
  ta.value = text;
  document.body.append(ta);
  ta.select();
  let ok = false;
  try { ok = document.execCommand('copy'); } catch { ok = false; }
  ta.remove();
  return ok;
}

async function restore(text) {
  if (!String(text || '').trim()) { toast('Paste a backup or choose a file first.'); return false; }
  try {
    const data = JSON.parse(String(text));
    const raw = data && data.app === 'shqipe' && data.state ? data.state : data;
    if (!raw || typeof raw !== 'object' || typeof raw.xp !== 'number' || typeof raw.lessons !== 'object') throw new Error('bad');
  } catch { toast('This is not a valid Shqipe backup.'); return false; }
  const sure = await confirmDialog({
    title: 'Replace your progress?', text: 'Everything on this device is replaced by the backup. This cannot be undone.',
    yes: 'Replace', no: 'Cancel', danger: true,
  });
  if (!sure) return false;
  try { store.importData(text); } catch (e) { toast(e && e.message ? e.message : 'This backup could not be read.'); return false; }
  toast('Backup restored. Mirë se u ktheve!');
  navigate('#/profile');
  return true;
}

function openImport() {
  const area = h('textarea', { class: 'me-textarea', rows: '6', placeholder: 'Paste the backup text here', 'aria-label': 'Backup text', spellcheck: 'false', autocapitalize: 'off', autocomplete: 'off' });
  const file = h('input', { type: 'file', accept: '.json,application/json,text/plain', class: 'me-file', 'aria-label': 'Choose a backup file' });
  file.addEventListener('change', async () => {
    const f = file.files && file.files[0];
    if (!f) return;
    if (f.size > 5_000_000) { toast('That file is too large to be a Shqipe backup.'); return; }
    try { area.value = await f.text(); } catch { toast('That file could not be read.'); }
  });
  const s = sheet({
    title: 'Restore a backup',
    content: [
      h('p', { class: 'x-note' }, 'Choose the file you saved, or paste the copied text.'),
      file, area,
      h('div', { class: 'btn-row me-sheet-foot' },
        h('button', { type: 'button', class: 'btn btn-ghost', onclick: () => s.close() }, 'Cancel'),
        h('button', { type: 'button', class: 'btn btn-primary', onclick: async () => { if (await restore(area.value)) s.close(); } }, 'Restore')),
    ],
  });
}

function backupCard() {
  const damaged = store.damagedCopy();
  return h('section', { class: 'me-card me-backup' },
    h('p', { class: 'me-row-title' }, 'Backup'),
    h('p', { class: 'me-row-sub' }, 'Your progress lives only on this device. Save a copy before you switch phones or clear your browser.'),
    h('div', { class: 'me-btns' },
      h('button', { type: 'button', class: 'btn me-small-btn', onclick: async () => {
        const name = `shqipe-backup-${store.dayKey()}.json`;
        if (android) { if (await saveFile(name, store.exportData())) toast('Backup file saved.'); return; }
        download(name, store.exportData());
        toast('Backup file saved to your downloads.');
      } }, '⬇ Save file'),
      h('button', { type: 'button', class: 'btn me-small-btn', onclick: async () => toast((await copyText(store.exportData())) ? 'Backup copied. Paste it somewhere safe.' : 'Copying is not possible here — use “Save file”.') }, '⧉ Copy'),
      h('button', { type: 'button', class: 'btn me-small-btn', onclick: openImport }, '⬆ Restore')),
    damaged ? h('p', { class: 'me-row-sub' }, 'An older save could not be read when the app started. It is still here.') : null,
    damaged ? h('div', { class: 'me-btns' }, h('button', { type: 'button', class: 'btn me-small-btn', onclick: async () => { if (await restore(damaged)) { store.dropDamaged(); navigate('#/profile'); } } }, 'Try the older save'),
      h('button', { type: 'button', class: 'btn me-small-btn', onclick: async () => toast((await copyText(damaged)) ? 'Copied. Paste it somewhere safe.' : 'Copying is not possible here.') }, '⧉ Copy it')) : null);
}

async function reset() {
  const xp = store.getState().xp;
  const sure = await confirmDialog({
    title: 'Start from zero?',
    text: `This deletes all progress on this device${xp ? ` (${xp} XP, your words, streak and postcards)` : ''}. It cannot be undone — save a backup first if you are not sure.`,
    yes: 'Delete everything', no: 'Keep it', danger: true, mood: 'sad',
  });
  if (!sure) return;
  store.resetAll();
  toast('Progress deleted. A fresh trip starts in Tiranë.');
  navigate('#/profile');
}

export default {
  render(container) {
    clear(container);
    container.append(
      h('header', { class: 'x-head' },
        h('div', { class: 'x-head-text' }, h('h1', { class: 'x-title' }, 'Me'))),
      hero(), calendar(), reminderCard(), stats(),
      h('a', { class: 'action-card me-game', href: '#/game' },
        h('span', { class: 'action-icon', 'aria-hidden': 'true' }, '⚡'),
        h('span', { class: 'action-text' },
          h('span', { class: 'action-title' }, 'Speed match'),
          h('span', { class: 'action-sub' }, bestScore() ? `Beat your best: ${bestScore()}` : '60 seconds, as many pairs as you can')),
        h('span', { class: 'gr-go', 'aria-hidden': 'true' }, '›')),
      ...achievements(), ...postcards(),
      h('h2', { class: 'section-title' }, 'Settings'),
      settingsCard(), voiceCard(), ...(android ? [] : [installCard()]), backupCard(),
      h('button', { type: 'button', class: 'btn btn-wide me-reset', onclick: reset }, 'Reset all progress'),
      h('p', { class: 'me-foot' }, 'Shqipe · no ads, no hearts, no account. Rrugë të mbarë!'),
      h('p', { class: 'me-foot' }, h('a', { href: 'privacy.html' }, 'Privacy')),
      versionFooter());
  },
  destroy() { onInstallChange = null; },
};
