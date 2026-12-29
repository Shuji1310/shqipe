// Speaking practice: read a sentence out loud, the phone checks it.
import * as store from '../store.js';
import { units } from '../content.js';
import { h, clear, mascot, confetti, toast } from '../ui.js';
import { runSession } from '../exercises.js';
import { sfx } from '../audio.js';
import { canRecognise, speechRefused, retrySpeech } from '../speech.js';
import { lessonSentences, speakExercise } from '../speaking.js';
import { freshFirst } from '../recent.js';

const ROUND = 8;
let root = null;
let active = null;

/** Per place: the sentences of its finished lessons. Before the first lesson: lesson 1 of Tiranë. */
function groups() {
  const out = [];
  for (const u of units()) {
    if (u.missing) continue;
    const sentences = (u.lessons || []).filter((l) => store.isLessonDone(l.id)).flatMap(lessonSentences);
    if (sentences.length) out.push({ unit: u, sentences });
  }
  if (!out.length) {
    const u = units().find((x) => !x.missing);
    const sentences = u ? u.lessons.flatMap(lessonSentences) : [];
    if (sentences.length) out.push({ unit: u, sentences });
  }
  return out;
}

function start(sentences) {
  const list = freshFirst(sentences).slice(0, ROUND).map((s) => ({ ...speakExercise(s), skipOne: true }));
  document.body.classList.add('no-tabbar');
  active = runSession(root, list, {
    title: 'Speaking',
    onQuit: () => { active = null; overview(); },
    onFinish: (r) => { active = null; results(r, sentences); },
  });
}

function results({ correct }, sentences) {
  if (!correct) { toast('No sentence this time. Try again whenever you like.'); overview(); return; }
  store.addXp(correct * 2, 'speaking');
  clear(root).append(h('div', { class: 'results' },
    h('div', { class: 'results-top' }, mascot('cheer', 132),
      h('h1', { class: 'results-title', lang: 'sq' }, 'Të lumtë!'),
      h('p', { class: 'results-sub' }, `You said ${correct} ${correct === 1 ? 'sentence' : 'sentences'} in Albanian, out loud.`)),
    h('div', { class: 'tiles' },
      h('div', { class: 'tile tile-xp' }, h('span', { class: 'tile-value' }, `+${correct * 2}`), h('span', { class: 'tile-label' }, 'XP')),
      h('div', { class: 'tile' }, h('span', { class: 'tile-value' }, String(correct)), h('span', { class: 'tile-label' }, 'said right'))),
    h('div', { class: 'results-foot' },
      h('button', { type: 'button', class: 'btn btn-ghost', onclick: overview }, 'Finish'),
      h('button', { type: 'button', class: 'btn btn-primary btn-grow', onclick: () => start(sentences) }, 'Another round'))));
  window.scrollTo(0, 0);
  sfx.finish();
  confetti({ count: 90 });
}

function overview() {
  if (!root) return;
  document.body.classList.remove('no-tabbar');
  clear(root).append(h('header', { class: 'x-head' },
    h('a', { class: 'x-back', href: '#/review', 'aria-label': 'Back' }, '←'),
    h('div', { class: 'x-head-text' }, h('h1', { class: 'x-title' }, 'Speaking'), h('p', { class: 'x-sub' }, 'Read it out loud. Shqipe checks it.'))));
  if (!canRecognise()) {
    root.append(h('div', { class: 'empty-state x-empty' }, mascot('thinking', 120),
      h('h2', null, 'Not on this device'),
      h('p', null, 'Checking spoken Albanian works in Chrome on Android and on computers. Here you can still tap any speaker button and repeat.'),
      speechRefused() ? h('button', { type: 'button', class: 'btn', onclick: () => { retrySpeech(); overview(); } }, 'Try again') : null));
    return;
  }
  const list = groups();
  const all = list.flatMap((g) => g.sentences);
  root.append(
    h('ol', { class: 'say-steps' },
      h('li', null, 'Read the sentence on the screen.'),
      h('li', null, 'Not sure? Tap 🔊 to hear it, or 🐢 for slow.'),
      h('li', null, 'Tap 🎤 and say it. Green words are right.')),
    h('button', { type: 'button', class: 'btn btn-primary btn-wide', onclick: () => start(all) }, `Start · ${Math.min(ROUND, all.length)} sentences`));
  if (list.length > 1) {
    root.append(h('h2', { class: 'section-title' }, 'Or pick a place'),
      h('div', { class: 'x-actions' }, list.map((g) => h('button', { type: 'button', class: 'action-card', onclick: () => start(g.sentences) },
        h('span', { class: 'action-icon', 'aria-hidden': 'true' }, g.unit.emoji || '📍'),
        h('span', { class: 'action-text' }, h('span', { class: 'action-title' }, g.unit.place), h('span', { class: 'action-sub' }, `${g.sentences.length} sentences · ${g.unit.title}`))))));
  }
}

export default {
  render(container) { root = container; overview(); },
  canLeave: () => (active ? active.canLeave() : true),
  destroy() { if (active) { active.destroy(); active = null; } root = null; },
};
