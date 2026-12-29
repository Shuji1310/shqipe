// Verb trainer: short drills on the forms, weakest first, plus a table per verb.
import * as store from '../store.js';
import { loadJSON } from '../content.js';
import { addToLexicon } from '../check.js';
import { h, clear, mascot, confetti, sheet, speakerButton, mdEl } from '../ui.js';
import { runSession } from '../exercises.js';
import { sfx } from '../audio.js';
import { PERSONS, TENSES, form, phrase, english, drill, activeVerbs, mastery } from '../verbs.js';

let root = null;
let active = null;
let verbs = null;
let tense = 'present';
let alive = 0;

const stats = () => store.getFlag('verbStats') || {};

function start(list, tenses) {
  const answered = new Set();
  document.body.classList.add('no-tabbar');
  active = runSession(root, drill(list, stats(), tenses), {
    title: 'Verbs',
    onQuit: () => { active = null; overview(); },
    onProgress: ({ last }) => {
      const ex = last.exercise;
      if (answered.has(ex)) return; // the repeat of a wrong one does not count
      answered.add(ex);
      const s = { ...stats() };
      s[ex.key] = last.correct ? Math.min(3, (s[ex.key] || 0) + 1) : 0;
      store.setFlag('verbStats', s);
    },
    onFinish: (r) => { active = null; results(r, list, tenses); },
  });
}

function results({ correct, total, mistakes }, list, tenses) {
  if (correct) store.addXp(correct, 'verbs');
  clear(root).append(h('div', { class: 'results' },
    h('div', { class: 'results-top' }, mascot(correct >= total * 0.8 ? 'cheer' : 'happy', 132),
      h('h1', { class: 'results-title', lang: 'sq' }, 'Shumë mirë!'),
      h('p', { class: 'results-sub' }, 'The forms you missed come first in the next round.')),
    h('div', { class: 'tiles' },
      h('div', { class: 'tile tile-xp' }, h('span', { class: 'tile-value' }, `+${correct}`), h('span', { class: 'tile-label' }, 'XP')),
      h('div', { class: 'tile' }, h('span', { class: 'tile-value' }, `${correct}/${total}`), h('span', { class: 'tile-label' }, 'first try'))),
    mistakes.length ? h('section', { class: 'mistakes' }, h('h2', { class: 'section-title' }, 'To remember'),
      h('ul', { class: 'mistake-list' }, mistakes.map((m) => h('li', { class: 'mistake' }, mdEl(m.exercise.explain, 'mistake-explain'))))) : null,
    h('div', { class: 'results-foot' },
      h('button', { type: 'button', class: 'btn btn-ghost', onclick: overview }, 'Finish'),
      h('button', { type: 'button', class: 'btn btn-primary btn-grow', onclick: () => start(list, tenses) }, 'Another round'))));
  window.scrollTo(0, 0);
  sfx.finish();
  if (correct === total) confetti({ count: 90 });
}

function openVerb(verb) {
  const t = TENSES.find((x) => x.id === tense);
  const s = sheet({
    title: `${verb.sq} · to ${verb.en.base}`, className: 'sheet-tall',
    content: [
      h('p', { class: 'x-note' }, `${t.label}${verb.regular ? ' · regular: every -oj verb works like this' : ' · irregular'}`),
      h('ul', { class: 'vb-table' }, PERSONS.map((p, i) => h('li', null,
        h('span', { class: 'vb-who', lang: 'sq' }, p.label || p.sq.toLowerCase()),
        h('span', { class: 'vb-form', lang: 'sq' }, form(verb, tense, i)),
        h('span', { class: 'vb-en' }, english(verb, tense, i).replace(/^he /, 'he / she ')),
        speakerButton(phrase(verb, tense, i), { size: 'sm', label: `Listen: ${phrase(verb, tense, i)}` })))),
      verb.note ? h('p', { class: 'x-note' }, verb.note) : null,
      h('button', { type: 'button', class: 'btn btn-primary btn-wide', onclick: () => { s.close(); start([verb], [tense]); } }, `Practise ${verb.sq}`),
    ],
  });
}

function overview() {
  if (!root) return;
  document.body.classList.remove('no-tabbar');
  const st = stats();
  const now = activeVerbs(verbs, st, tense);
  const pick = h('div', { class: 'me-seg vb-tenses', role: 'group', 'aria-label': 'Time' }, TENSES.map((t) => h('button', {
    type: 'button', class: 'me-seg-btn', 'aria-pressed': String(t.id === tense), onclick: () => { tense = t.id; overview(); },
  }, t.label)));
  clear(root).append(
    h('header', { class: 'x-head' },
      h('a', { class: 'x-back', href: '#/review', 'aria-label': 'Back' }, '←'),
      h('div', { class: 'x-head-text' }, h('h1', { class: 'x-title' }, 'Verb trainer'), h('p', { class: 'x-sub' }, 'Short drills until the endings come by themselves.'))),
    pick,
    h('p', { class: 'x-note' }, `Like “${TENSES.find((t) => t.id === tense).example}”. You start with 4 verbs; a new one joins each time you know one well.`),
    h('button', { type: 'button', class: 'btn btn-primary btn-wide', onclick: () => start(now, [tense]) }, 'Start · 10 questions'),
    h('h2', { class: 'section-title' }, 'The verbs'),
    h('ul', { class: 'vb-list' }, verbs.map((v) => {
      const m = mastery(st, v, tense);
      return h('li', null, h('button', { type: 'button', class: `vb-item${now.includes(v) ? '' : ' later'}`, onclick: () => openVerb(v) },
        h('span', { class: 'vb-name', lang: 'sq' }, v.sq),
        h('span', { class: 'vb-en' }, `to ${v.en.base}`),
        h('span', { class: 'vb-bar', role: 'img', 'aria-label': `${Math.round(m * 100)} % known` }, h('span', { style: { width: `${Math.round(m * 100)}%` } }))));
    })));
}

export default {
  async render(container) {
    root = container;
    const mine = ++alive;
    if (!verbs) {
      const data = await loadJSON('verbs.json');
      verbs = data.verbs;
      addToLexicon(verbs.flatMap((v) => [...v.present, ...v.past, ...v.subj]));
    }
    if (mine === alive) overview();
  },
  canLeave: () => (active ? active.canLeave() : true),
  destroy() { alive += 1; if (active) { active.destroy(); active = null; } root = null; },
};
