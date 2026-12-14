// Speed match: 60 seconds, pair Albanian words with their meaning. #/game
import * as store from '../store.js';
import { h, clear, mascot, confetti } from '../ui.js';
import { sfx, speak } from '../audio.js';
import { normalize } from '../check.js';
import { shuffle } from './review.js';

const ROUND_MS = 60000;
const PAIRS = 6;
const BEST_KEY = 'gameBest';

let root = null;
let timer = null;
let run = 0; // bumps on every start/leave so stale timeouts do nothing

const shortEn = (en) => String(en || '').replace(/\s*\([^)]*\)/g, '').trim() || String(en || '');

/** Known words with a unique Albanian and a unique English side. */
function pool() {
  const sqSeen = new Set(), enSeen = new Set(), out = [];
  for (const w of shuffle(store.knownWords())) {
    if (!w || !w.sq || !w.en) continue;
    const sq = normalize(w.sq), en = normalize(shortEn(w.en));
    if (!sq || !en || sqSeen.has(sq) || enSeen.has(en) || sq === en) continue;
    sqSeen.add(sq); enSeen.add(en);
    out.push({ sq: w.sq, en: shortEn(w.en) });
  }
  return out;
}

export function bestScore() { return Number(store.getFlag(BEST_KEY)) || 0; }

function stop() {
  run += 1;
  if (timer) { clearInterval(timer); timer = null; }
}

function leave() {
  if (history.length > 1) history.back(); else location.hash = '#/';
}

function intro() {
  if (!root) return;
  stop();
  const words = pool();
  const best = bestScore();
  clear(root);
  const head = h('header', { class: 'session-head' },
    h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Close', onclick: leave }, '✕'),
    h('span', { class: 'gm-head-title' }, 'Speed match'));
  if (words.length < PAIRS) {
    root.append(h('div', { class: 'gm' }, head, h('div', { class: 'empty-state' },
      mascot('thinking', 120),
      h('h1', null, 'Pack a few words first'),
      h('p', null, `Speed match plays with words you already know. It needs at least ${PAIRS} — you have ${words.length}. One lesson is enough.`),
      h('a', { class: 'btn btn-primary', href: '#/' }, 'To the journey'))));
    return;
  }
  root.append(h('div', { class: 'gm' }, head,
    h('div', { class: 'gm-intro' },
      mascot('cheer', 128),
      h('h1', { class: 'gm-title' }, 'Speed match'),
      h('p', { class: 'gm-lead' }, 'Pair each Albanian word with its meaning. You have 60 seconds.'),
      h('ul', { class: 'gm-rules' },
        h('li', null, h('span', { 'aria-hidden': 'true' }, '🔥'), ' Every pair in a row raises the multiplier, up to ×5.'),
        h('li', null, h('span', { 'aria-hidden': 'true' }, '💥'), ' A wrong pair resets it — no other penalty.'),
        h('li', null, h('span', { 'aria-hidden': 'true' }, '🧳'), ` Drawn from your ${words.length} known words.`)),
      h('div', { class: 'gm-best' }, h('span', { class: 'gm-best-label' }, 'Best score'), h('span', { class: 'gm-best-value' }, best ? String(best) : '—'))),
    h('footer', { class: 'pager-foot' },
      h('button', { type: 'button', class: 'btn btn-primary btn-grow', onclick: () => play(words) }, 'Start'))));
}

function play(words) {
  if (!root) return;
  stop();
  const mine = run;
  let score = 0, combo = 0, pairs = 0, bestCombo = 0, left = 0, selected = null, busy = false;
  let deck = shuffle(words);
  const t0 = performance.now();

  const fill = h('div', { class: 'progress-fill gm-time-fill', style: { width: '100%' } });
  const clock = h('span', { class: 'gm-clock', 'aria-hidden': 'true' }, '60');
  const scoreEl = h('span', { class: 'gm-score-value' }, '0');
  const comboEl = h('span', { class: 'gm-combo' }, '×1');
  const grid = h('div', { class: 'gm-grid' });
  clear(root).append(h('div', { class: 'gm gm-play' },
    h('header', { class: 'session-head' },
      h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Quit', onclick: intro }, '✕'),
      h('div', { class: 'progress gm-time', role: 'timer', 'aria-label': 'Time left' }, fill),
      clock),
    h('div', { class: 'gm-hud' },
      h('div', { class: 'gm-score' }, h('span', { class: 'gm-score-label' }, 'Score'), scoreEl),
      comboEl),
    grid));

  const multiplier = () => Math.min(5, 1 + combo);

  function deal() {
    if (deck.length < PAIRS) deck = shuffle(words);
    const hand = deck.splice(0, PAIRS);
    left = hand.length;
    selected = null;
    const tiles = shuffle(hand.flatMap((w, id) => [{ id, side: 'sq', text: w.sq }, { id, side: 'en', text: w.en }]));
    clear(grid);
    for (const t of tiles) {
      const b = h('button', { type: 'button', class: `gm-tile gm-${t.side}${t.text.length > 14 ? ' is-long' : ''}`, lang: t.side === 'sq' ? 'sq' : 'en' }, t.text);
      b.addEventListener('click', () => pick(t, b));
      grid.append(b);
    }
  }

  function pick(t, b) {
    if (busy || b.disabled || mine !== run) return;
    if (selected && selected.b === b) { b.classList.remove('selected'); selected = null; return; }
    if (!selected || selected.t.side === t.side) {
      if (selected) selected.b.classList.remove('selected');
      selected = { t, b };
      b.classList.add('selected');
      sfx.tap();
      return;
    }
    const a = selected;
    selected = null;
    a.b.classList.remove('selected');
    if (a.t.id === t.id) {
      score += 10 * multiplier();
      combo += 1; pairs += 1; left -= 1;
      bestCombo = Math.max(bestCombo, combo);
      for (const x of [a.b, b]) { x.disabled = true; x.classList.add('matched'); }
      sfx.correct();
      speak(a.t.side === 'sq' ? a.t.text : t.text, { auto: true });
      scoreEl.textContent = String(score);
      scoreEl.classList.remove('bump'); void scoreEl.offsetWidth; scoreEl.classList.add('bump');
      if (left === 0) setTimeout(() => { if (mine === run) deal(); }, 260);
    } else {
      combo = 0;
      busy = true;
      sfx.wrong();
      for (const x of [a.b, b]) x.classList.add('is-wrong', 'shake');
      setTimeout(() => { for (const x of [a.b, b]) x.classList.remove('is-wrong', 'shake'); busy = false; }, 420);
    }
    comboEl.textContent = `×${multiplier()}`;
    comboEl.classList.toggle('hot', multiplier() >= 3);
  }

  deal();
  timer = setInterval(() => {
    if (mine !== run) return;
    const remain = Math.max(0, ROUND_MS - (performance.now() - t0));
    fill.style.width = `${(remain / ROUND_MS) * 100}%`;
    clock.textContent = String(Math.ceil(remain / 1000));
    fill.classList.toggle('low', remain < 10000);
    if (remain <= 0) over({ score, pairs, bestCombo, words });
  }, 100);
}

function over({ score, pairs, bestCombo, words }) {
  stop();
  if (!root) return;
  const before = bestScore();
  const record = score > before;
  if (record) store.setFlag(BEST_KEY, score);
  const xp = Math.min(10, Math.floor(pairs / 2));
  if (xp > 0) store.addXp(xp, 'game');
  clear(root).append(h('div', { class: 'results' },
    h('div', { class: 'results-top' },
      mascot(record && score > 0 ? 'cheer' : 'happy', 128),
      h('h1', { class: 'results-title' }, record && score > 0 ? 'New record!' : 'Time!'),
      h('p', { class: 'results-sub' }, pairs ? `${pairs} ${pairs === 1 ? 'pair' : 'pairs'} in 60 seconds, best run ${bestCombo} in a row.` : 'No pairs this time — the next round is yours.')),
    h('div', { class: 'tiles' },
      h('div', { class: 'tile' }, h('span', { class: 'tile-value' }, String(score)), h('span', { class: 'tile-label' }, 'score')),
      h('div', { class: 'tile' }, h('span', { class: 'tile-value' }, String(Math.max(before, score))), h('span', { class: 'tile-label' }, 'best')),
      h('div', { class: 'tile tile-xp' }, h('span', { class: 'tile-value' }, `+${xp}`), h('span', { class: 'tile-label' }, 'XP'))),
    h('div', { class: 'results-foot' },
      h('button', { type: 'button', class: 'btn btn-ghost', onclick: leave }, 'Done'),
      h('button', { type: 'button', class: 'btn btn-primary btn-grow', onclick: () => play(words) }, 'Play again'))));
  sfx.finish();
  if (record && score > 0) confetti({ count: 110 });
}

export default {
  tabbar: false,
  render(container) {
    root = container;
    container.classList.add('is-session');
    intro();
  },
  destroy() {
    stop();
    root = null;
  },
};
