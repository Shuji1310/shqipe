// Review: spaced repetition of words and of the exact exercises that went wrong.
import * as store from '../store.js';
import { h, clear, mascot, toast, confetti, mdEl } from '../ui.js';
import { runSession } from '../exercises.js';
import { canSpeak, sfx, voiceNotice } from '../audio.js';
import { normalize, promptText, confusable, alsoRight, albanianText } from '../check.js';
import { allLessons } from '../content.js';
import { freshFirst } from '../recent.js';
import { asListening } from '../steps.js';

export const ROUND = 12; // cards in one round
const MAX = ROUND;
const BOXES = [
  { label: 'New', hint: '1 day' },
  { label: 'Fresh', hint: '3 days' },
  { label: 'Settling', hint: '1 week' },
  { label: 'Solid', hint: '2 weeks' },
  { label: 'Deep', hint: '5 weeks' },
];

export function shuffle(list) {
  const out = list.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

const norm = (s) => normalize(s);
const isVerb = (w) => /^to /i.test(String(w.en || ''));

/** "mirë / mirë se vini" → ['mirë', 'mirë se vini', whole] so each alternative is accepted. */
function alternatives(text) {
  const whole = String(text || '').trim();
  const parts = whole.split(/\s+\/\s+/).map((s) => s.trim()).filter(Boolean);
  return parts.length > 1 ? [...parts, whole] : [whole];
}

function distractors(word, pool, field, n = 3) {
  const seen = new Set([norm(word[field])]);
  const scored = [];
  for (const w of shuffle(pool)) {
    if (!w || !w.sq || !w.en) continue;
    if (norm(w.sq) === norm(word.sq) || confusable(word, w)) continue; // never a second right answer
    const key = norm(w[field]);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    let score = 0;
    if (isVerb(w) === isVerb(word)) score += 2;
    if (!!w.gender === !!word.gender) score += 1;
    if (w.unitId && w.unitId === word.unitId) score += 1;
    scored.push({ w, score });
  }
  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, n).map((x) => x.w[field]);
}

/**
 * Turn a vocab item into an exercise. turn picks the kind:
 * 0 mcq sq→en · 1 mcq en→sq · 2 type en→sq · 3 listen (only with an Albanian voice).
 */
export function wordExercise(word, pool, turn = 0) {
  if (!word || !word.sq || !word.en) return null;
  const modes = canSpeak() ? ['sq2en', 'en2sq', 'type', 'listen'] : ['sq2en', 'en2sq', 'type'];
  let mode = modes[Math.abs(turn) % modes.length];
  const extra = [word.pron ? `Say it: ${word.pron}.` : '', word.note || ''].filter(Boolean).join(' ');
  const explain = `**${word.sq}** means “${word.en}”.${extra ? ` ${extra}` : ''}`;

  if (mode === 'sq2en' || mode === 'en2sq') {
    const field = mode === 'sq2en' ? 'en' : 'sq';
    const wrong = distractors(word, pool, field);
    if (wrong.length >= 2) {
      const options = shuffle([word[field], ...wrong]);
      return mode === 'sq2en'
        ? { type: 'mcq', prompt: 'What does this mean?', sq: word.sq, options, answer: options.indexOf(word.en), explain }
        : { type: 'mcq', prompt: `How do you say “${word.en}”?`, options, answer: options.indexOf(word.sq), explain };
    }
    mode = 'type';
  }
  if (mode === 'listen') return { type: 'listen', sq: word.sq, en: word.en, explain };

  // Other known words with the same English meaning are right answers too.
  const same = pool.filter((w) => w && w.sq && w.en && norm(w.sq) !== norm(word.sq) && alsoRight(word, w)).map((w) => w.sq);
  return { type: 'type', direction: 'en2sq', prompt: word.en, answers: [...alternatives(word.sq), ...same], explain };
}

function wordPool() {
  const known = store.knownWords();
  if (known.length) return known;
  return store.srsItems().filter((i) => i.kind === 'word' && i.ref && i.ref.sq).map((i) => ({ ...i.ref, unitId: i.unitId, lessonId: i.lessonId }));
}

/** Exercises of finished lessons that use a word inside a sentence: the same word, but not the same question. */
function sentencesWith(used) {
  const all = allLessons().map((x) => x.lesson).filter((l) => store.isLessonDone(l.id))
    .flatMap((l) => (l.exercises || []).filter((e) => ['bank', 'fill', 'listen'].includes(e.type)))
    .map((ex) => ({ ex, words: ` ${norm(albanianText(ex))} ` })).filter((x) => x.words.trim().includes(' '));
  return (word) => {
    const w = norm(word.sq);
    const hit = w && freshFirst(all.filter((x) => !used.has(x.words.trim()) && x.words.includes(` ${w} `)), (x) => albanianText(x.ex))[0];
    if (!hit) return null;
    return hit.ex;
  };
}

/** items: srs items (or {kind:'word', ref} without id for free practice) → { exercises, byExercise } */
function buildQueue(items) {
  const pool = wordPool();
  // No Albanian text twice in one round, and never two listening questions in a row.
  const textOf = (ex) => norm(albanianText(ex));
  const used = new Set(items.filter((i) => i.kind !== 'word' && i.ref).map((i) => textOf(i.ref)).filter(Boolean));
  const inSentence = sentencesWith(used);
  let last = '';
  const vary = (ex) => (ex && last !== 'listen' && Math.random() < 0.35 ? asListening(ex) : ex);
  const byExercise = new Map();
  const exercises = [];
  items.forEach((item, i) => {
    let ex = null;
    // Every other word is asked inside a sentence; a saved mistake is asked in another way where that is possible.
    if (item.kind === 'word') {
      const word = { ...item.ref, unitId: item.unitId };
      const turn = i + (item.box || 1) - 1;
      const alone = () => { const e = wordExercise(word, pool, turn); return e?.type === 'listen' && last === 'listen' ? wordExercise(word, pool, turn + 1) : e; };
      const inside = i % 2 ? inSentence(item.ref) : null;
      ex = inside && !(inside.type === 'listen' && last === 'listen') ? vary(inside) : alone();
    } else if (item.ref && typeof item.ref === 'object' && item.ref.type) ex = vary(item.ref);
    if (!ex) return;
    if (byExercise.has(ex)) return;
    used.add(textOf(ex));
    last = ex.type;
    byExercise.set(ex, item);
    exercises.push(ex);
  });
  return { exercises, byExercise };
}

function untilText(ms) {
  const min = Math.max(1, Math.round(ms / 60000));
  if (min < 60) return `${min} min`;
  const hours = Math.round(min / 60);
  if (hours < 24) return `${hours} h`;
  const days = Math.round(hours / 24);
  return days === 1 ? '1 day' : `${days} days`;
}

/** Up to MAX due cards: mostly words, but always some of the saved mistakes when there are any. */
function pickDue() {
  const due = store.srsDue();
  const mistakes = due.filter((i) => i.kind === 'exercise');
  const words = due.filter((i) => i.kind !== 'exercise');
  const nMistakes = Math.min(mistakes.length, Math.max(5, MAX - words.length));
  return shuffle([...words.slice(0, MAX - nMistakes), ...mistakes.slice(0, nMistakes)]);
}

// ---------- screen ----------
let active = null;
let root = null;

function sessionMode(on) {
  if (!root) return;
  root.classList.toggle('is-session', on);
  document.body.classList.toggle('no-tabbar', on);
}

function start(items, title, mode) {
  const { exercises, byExercise } = buildQueue(items);
  if (!exercises.length) { toast('Nothing to practise here yet.'); return; }
  const note = voiceNotice();
  if (note) toast(note, { ms: 6000 });
  const answered = new Set();
  let xp = 0, up = 0;
  const due = new Set(store.srsDue().map((i) => i.id));
  sessionMode(true);
  active = runSession(root, exercises, {
    title,
    onQuit: () => { active = null; overview(); },
    onProgress: ({ last }) => {
      const item = last && byExercise.get(last.exercise);
      if (!item || answered.has(item)) return; // the retry of a wrong card does not count twice
      answered.add(item);
      xp += 1;
      // Cards that are not due yet only move when they go wrong: no shortcut to box 5.
      if (item.id && (due.has(item.id) || !last.correct)) {
        const res = store.srsAnswer(item.id, !!last.correct);
        if (res && last.correct) up += 1;
      } else {
        store.addXp(1, 'practice');
      }
    },
    onFinish: (result) => { active = null; results(result, { xp, up, mode }); },
  });
}

function results(result, { xp, up, mode }) {
  const pct = result.total ? Math.round((result.correct / result.total) * 100) : 100;
  const left = store.srsDue().length;
  const good = pct >= 80;
  clear(root).append(h('div', { class: 'results' },
    h('div', { class: 'results-top' },
      mascot(good ? 'cheer' : 'happy', 124),
      h('h1', { class: 'results-title', lang: 'sq' }, good ? 'Të lumtë!' : 'Mirë!'),
      h('p', { class: 'results-sub' }, mode === 'due'
        ? (up ? `${up} ${up === 1 ? 'card moves' : 'cards move'} up a box and will come back later.` : 'These cards will come back soon — that is how they stick.')
        : 'Extra practice done. Every round makes you quicker.')),
    h('div', { class: 'tiles' },
      h('div', { class: 'tile tile-xp' }, h('span', { class: 'tile-value' }, `+${xp}`), h('span', { class: 'tile-label' }, 'XP')),
      h('div', { class: 'tile' }, h('span', { class: 'tile-value' }, `${pct}%`), h('span', { class: 'tile-label' }, 'first try')),
      h('div', { class: 'tile' }, h('span', { class: 'tile-value' }, String(result.total)), h('span', { class: 'tile-label' }, result.total === 1 ? 'card' : 'cards'))),
    result.mistakes.length ? h('section', { class: 'mistakes' },
      h('h2', { class: 'section-title' }, result.mistakes.length === 1 ? 'One to remember' : `${result.mistakes.length} to remember`),
      h('ul', { class: 'mistake-list' }, result.mistakes.map((m) => h('li', { class: 'mistake' },
        h('p', { class: 'mistake-prompt' }, promptText(m.exercise)),
        m.exercise.type !== 'match' ? h('p', { class: 'mistake-answer' }, h('span', { class: 'tag tag-good' }, 'Correct'), ' ', m.answer) : null,
        m.exercise.explain ? mdEl(m.exercise.explain, 'mistake-explain') : null))))
      : h('p', { class: 'results-note' }, 'Not a single slip. Shqipe is impressed.'),
    h('div', { class: 'results-foot' },
      h('button', { type: 'button', class: 'btn btn-ghost', onclick: overview }, 'Done'),
      left > 0 ? h('button', { type: 'button', class: 'btn btn-primary btn-grow', onclick: () => start(pickDue(), 'Review', 'due') }, `Review ${Math.min(left, MAX)} more`) : null)));
  window.scrollTo(0, 0);
  sfx.finish();
  if (good) confetti({ count: 90 });
}

function boxChart(items) {
  const counts = [0, 0, 0, 0, 0];
  for (const i of items) counts[Math.max(1, Math.min(5, i.box || 1)) - 1] += 1;
  const max = Math.max(1, ...counts);
  return h('div', { class: 'rv-boxes', role: 'img', 'aria-label': `Memory boxes: ${counts.map((c, i) => `${BOXES[i].label} ${c}`).join(', ')}` },
    counts.map((c, i) => h('div', { class: `rv-box rv-box-${i + 1}` },
      h('span', { class: 'rv-box-count' }, String(c)),
      h('span', { class: 'rv-box-track' }, h('span', { class: 'rv-box-fill', style: { height: `${c ? Math.max(8, Math.round((c / max) * 100)) : 0}%` } })),
      h('span', { class: 'rv-box-label' }, BOXES[i].label),
      h('span', { class: 'rv-box-hint' }, BOXES[i].hint))));
}

function trainers() {
  const card = (href, icon, title, sub) => h('a', { class: 'action-card', href },
    h('span', { class: 'action-icon', 'aria-hidden': 'true' }, icon),
    h('span', { class: 'action-text' }, h('span', { class: 'action-title' }, title), h('span', { class: 'action-sub' }, sub)));
  return [
    card('#/speak', '🎤', 'Speaking', 'Read a sentence out loud and get it checked'),
    card('#/verbs', '🔧', 'Verbs', 'I work, you work, she works …'),
  ];
}

function overview() {
  if (!root) return;
  sessionMode(false);
  clear(root);
  const items = store.srsItems();
  const due = store.srsDue();
  const known = store.knownWords();
  const mistakes = items.filter((i) => i.kind === 'exercise' && i.ref && i.ref.type);

  root.append(h('header', { class: 'x-head' },
    h('div', { class: 'x-head-text' },
      h('h1', { class: 'x-title' }, 'Practice'),
      h('p', { class: 'x-sub' }, 'Keep what you learned, or train one thing.'))));

  if (!items.length && !known.length) {
    root.append(h('div', { class: 'notice' },
      h('span', { class: 'notice-icon', 'aria-hidden': 'true' }, '🔁'),
      h('p', null, 'After your first lesson, its words come back here the next day.')),
      h('div', { class: 'x-actions' }, trainers()));
    return;
  }

  const now = Date.now();
  const dueIds = new Set(due.map((i) => i.id));
  const next = items.filter((i) => !dueIds.has(i.id)).sort((a, b) => a.due - b.due)[0];
  const dueWords = due.filter((i) => i.kind === 'word').length;
  root.append(h('section', { class: `rv-hero${due.length ? '' : ' rv-hero-clear'}` },
    h('div', { class: 'rv-hero-main' },
      h('span', { class: 'rv-hero-num' }, String(Math.min(due.length, MAX))),
      h('span', { class: 'rv-hero-label' }, due.length === 1 ? 'card for today' : 'cards for today'),
      h('span', { class: 'rv-hero-sub' }, due.length
        ? due.length > MAX ? 'One short round a day is enough.' : `${dueWords} ${dueWords === 1 ? 'word' : 'words'} · ${due.length - dueWords} from your mistakes`
        : next ? `All caught up. Next card in ${untilText(store.startOfDay(next.due) - now)}.` : 'All caught up.')),
    h('span', { class: 'rv-hero-eagle' }, mascot(due.length ? 'thinking' : 'happy', 92)),
    h('button', {
      type: 'button', class: 'btn btn-hero btn-wide', disabled: !due.length,
      onclick: () => start(pickDue(), 'Review', 'due'),
    }, due.length ? 'Start' : 'Nothing for today')));

  root.append(
    h('h2', { class: 'section-title' }, 'Train one thing'),
    h('div', { class: 'x-actions' }, trainers(),
      h('button', {
        type: 'button', class: `action-card${mistakes.length ? '' : ' locked'}`,
        onclick: () => {
          if (!mistakes.length) { toast('No mistakes saved. Exercises you get wrong in lessons are kept here.'); return; }
          start(freshFirst(mistakes, (m) => albanianText(m.ref)).slice(0, MAX), 'My mistakes', 'mistakes');
        },
      },
        h('span', { class: 'action-icon', 'aria-hidden': 'true' }, '🩹'),
        h('span', { class: 'action-text' },
          h('span', { class: 'action-title' }, 'My mistakes'),
          h('span', { class: 'action-sub' }, mistakes.length ? `${mistakes.length} ${mistakes.length === 1 ? 'exercise' : 'exercises'} that went wrong, any time` : 'Nothing saved yet'))),
      h('button', {
        type: 'button', class: `action-card${known.length ? '' : ' locked'}`,
        onclick: () => {
          if (!known.length) { toast('Finish a lesson first — then its words can be practised here.'); return; }
          const byId = new Map(items.map((i) => [i.id, i]));
          const picks = freshFirst(known).slice(0, 12).map((w) => byId.get(w.srsId) || { kind: 'word', ref: w, unitId: w.unitId, lessonId: w.lessonId, box: 1 + Math.floor(Math.random() * 4) });
          start(picks, 'Free practice', 'free');
        },
      },
        h('span', { class: 'action-icon', 'aria-hidden': 'true' }, '🎲'),
        h('span', { class: 'action-text' },
          h('span', { class: 'action-title' }, 'Mixed words'),
          h('span', { class: 'action-sub' }, known.length ? `12 random words out of your ${known.length}` : 'Opens after your first lesson'))),
      h('a', { class: 'action-card', href: '#/game' },
        h('span', { class: 'action-icon', 'aria-hidden': 'true' }, '⚡'),
        h('span', { class: 'action-text' },
          h('span', { class: 'action-title' }, 'Speed match'),
          h('span', { class: 'action-sub' }, '60 seconds, as many pairs as you can')))),
    h('details', { class: 'rv-more' },
      h('summary', null, 'How do the cards work?'),
      h('p', { class: 'x-note' }, 'A right answer moves a card one box up, so you see it less often. A wrong one goes back to the first box and returns tomorrow.'),
      boxChart(items)));
}

export default {
  render(container) {
    root = container;
    overview();
  },
  canLeave: () => (active ? active.canLeave() : true),
  destroy() {
    if (active) { active.destroy(); active = null; }
    root = null;
  },
};
