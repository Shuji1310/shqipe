// Alphabet trainer: the 36 letters, their sounds, and a letter quiz.
import * as store from '../store.js';
import { loadJSON } from '../content.js';
import { h, clear, mascot, mdEl, sheet, speakerButton, confetti, toast } from '../ui.js';
import { runSession } from '../exercises.js';
import { sfx } from '../audio.js';
import { shuffle } from './review.js';

// Letters learners mix up — used to pick tempting wrong answers.
const CONFUSED = [
  ['c', 'ç', 'q', 'x', 'xh', 'gj'], ['s', 'z', 'sh', 'zh'], ['d', 'dh', 't', 'th'],
  ['l', 'll'], ['r', 'rr'], ['e', 'ë', 'y', 'u', 'i'], ['j', 'nj', 'gj', 'y'], ['g', 'gj', 'xh'], ['n', 'nj'],
];

let data = null;     // cached alphabet.json
let active = null;
let root = null;
let alive = 0;

function clean(raw) {
  const letters = (raw && Array.isArray(raw.letters) ? raw.letters : [])
    .filter((l) => l && typeof l.letter === 'string' && l.letter.trim())
    .map((l) => ({ ...l, key: String(l.key || l.letter.split(' ').pop() || '').toLowerCase() }));
  return { intro: raw && typeof raw.intro === 'string' ? raw.intro : '', letters };
}

const cap = (key) => key.charAt(0).toUpperCase() + key.slice(1);

function rivals(letter, letters, test, n = 3) {
  const near = new Set(CONFUSED.filter((g) => g.includes(letter.key)).flat());
  const ok = letters.filter((l) => l.key !== letter.key && test(l));
  const first = shuffle(ok.filter((l) => near.has(l.key)));
  const rest = shuffle(ok.filter((l) => !near.has(l.key)));
  return [...first, ...rest].slice(0, n);
}

function quizQuestion(letter, letters, kind) {
  const tip = letter.tip ? ` ${letter.tip}` : '';
  const explain = `**${cap(letter.key)}** sounds like ${letter.sound}.${letter.word ? ` Example: **${letter.word}**${letter.wordEn ? ` (${letter.wordEn})` : ''}.` : ''}${tip}`;
  if (kind === 'start' && letter.word) {
    // "dhelpër" starts with the single letter dh, not with d.
    const word = letter.word.toLowerCase();
    const prefix = letters.filter((l) => l.key !== letter.key && word.startsWith(l.key));
    const others = rivals(letter, letters, (l) => !word.startsWith(l.key), 3 - Math.min(1, prefix.length));
    const options = shuffle([letter, ...prefix.slice(0, 1), ...others]).map((l) => l.key);
    return {
      type: 'mcq', prompt: `Which letter of the alphabet starts this word${letter.wordEn ? ` (${letter.wordEn})` : ''}?`,
      sq: letter.word, options, answer: options.indexOf(letter.key),
      explain: letter.digraph ? `**${letter.key}** is written with two characters but counts as one letter. ${explain}` : explain,
    };
  }
  if (kind === 'sound' && letter.sound) {
    const options = shuffle([letter, ...rivals(letter, letters, (l) => l.sound && l.sound !== letter.sound)]).map((l) => l.sound);
    return { type: 'mcq', prompt: `How do you say the letter “${cap(letter.key)} ${letter.key}”?`, options, answer: options.indexOf(letter.sound), explain };
  }
  if (!letter.sound) return null;
  const options = shuffle([letter, ...rivals(letter, letters, (l) => l.sound !== letter.sound)]).map((l) => l.key);
  return { type: 'mcq', prompt: `Which letter makes this sound: ${letter.sound}?`, options, answer: options.indexOf(letter.key), explain };
}

function buildQuiz(letters) {
  const tricky = shuffle(letters.filter((l) => l.tricky || l.digraph));
  const plain = shuffle(letters.filter((l) => !(l.tricky || l.digraph)));
  const picks = shuffle([...tricky.slice(0, 7), ...plain]).slice(0, 10);
  const kinds = ['letter', 'sound', 'start'];
  return picks.map((l, i) => quizQuestion(l, letters, kinds[i % kinds.length])).filter((q) => q && q.options.length >= 3 && q.answer >= 0);
}

function sessionMode(on) {
  if (!root) return;
  root.classList.toggle('is-session', on);
  document.body.classList.toggle('no-tabbar', on);
}

function openLetter(letters, i) {
  const l = letters[i];
  const step = (d) => { s.close(); openLetter(letters, (i + d + letters.length) % letters.length); };
  const s = sheet({
    title: `Letter ${i + 1} of ${letters.length}`,
    className: 'ab-sheet',
    content: [
      h('div', { class: 'ab-big' },
        h('span', { class: `ab-big-letter${l.kind === 'vowel' ? ' is-vowel' : ''}`, lang: 'sq' }, l.letter),
        h('div', { class: 'ab-tags' },
          h('span', { class: 'ab-tag' }, l.kind === 'vowel' ? 'vowel' : 'consonant'),
          l.digraph ? h('span', { class: 'ab-tag ab-tag-di' }, 'two characters, one letter') : null,
          l.tricky ? h('span', { class: 'ab-tag ab-tag-tricky' }, 'watch out') : null)),
      l.sound ? h('p', { class: 'ab-sound' }, h('span', { class: 'ab-k' }, 'Sounds like'), l.sound) : null,
      l.word ? h('div', { class: 'ab-word' },
        h('span', { class: 'ab-word-emoji', 'aria-hidden': 'true' }, l.emoji || '🔤'),
        h('span', { class: 'ab-word-text' },
          h('span', { class: 'ab-word-sq', lang: 'sq' }, l.word),
          l.wordEn ? h('span', { class: 'ab-word-en' }, l.wordEn) : null),
        speakerButton(l.word, { size: 'md', label: `Listen: ${l.word}` }),
        speakerButton(l.word, { size: 'sm', slow: true })) : null,
      l.tip ? h('aside', { class: 'tip' }, h('span', { class: 'tip-icon', 'aria-hidden': 'true' }, '💡'), mdEl(l.tip, 'tip-text')) : null,
      h('div', { class: 'btn-row ab-nav' },
        h('button', { type: 'button', class: 'btn btn-ghost', onclick: () => step(-1) }, '‹ Before'),
        h('button', { type: 'button', class: 'btn btn-ghost', onclick: () => step(1) }, 'Next ›')),
    ],
  });
}

function quizResults(result, xp) {
  const best = Math.max(Number(store.getFlag('alphabetBest')) || 0, result.correct);
  store.setFlag('alphabetBest', best);
  const great = result.total > 0 && result.correct / result.total >= 0.8;
  clear(root).append(h('div', { class: 'results' },
    h('div', { class: 'results-top' },
      mascot(great ? 'cheer' : 'happy', 124),
      h('h1', { class: 'results-title', lang: 'sq' }, great ? 'Bravo!' : 'Mirë!'),
      h('p', { class: 'results-sub' }, great ? 'You read Albanian letters like a local.' : 'The tricky ones get easier every round.')),
    h('div', { class: 'tiles' },
      h('div', { class: 'tile' }, h('span', { class: 'tile-value' }, `${result.correct}/${result.total}`), h('span', { class: 'tile-label' }, 'first try')),
      h('div', { class: 'tile tile-xp' }, h('span', { class: 'tile-value' }, `+${xp}`), h('span', { class: 'tile-label' }, 'XP')),
      h('div', { class: 'tile' }, h('span', { class: 'tile-value' }, `${best}/10`), h('span', { class: 'tile-label' }, 'best'))),
    result.mistakes.length ? h('p', { class: 'results-note' }, `Look again at: ${[...new Set(result.mistakes.map((m) => m.answer))].join(' · ')}`) : h('p', { class: 'results-note' }, 'All right at the first try.'),
    h('div', { class: 'results-foot' },
      h('button', { type: 'button', class: 'btn btn-ghost', onclick: page }, 'Letters'),
      h('button', { type: 'button', class: 'btn btn-primary btn-grow', onclick: startQuiz }, 'Another round'))));
  window.scrollTo(0, 0);
  sfx.finish();
  if (great) confetti({ count: 90 });
}

function startQuiz() {
  if (!root || !data) return;
  const quiz = buildQuiz(data.letters);
  if (quiz.length < 3) { toast('The quiz needs the full alphabet. Try again later.'); return; }
  sessionMode(true);
  active = runSession(root, quiz, {
    title: 'Letter quiz',
    onQuit: () => { active = null; page(); },
    onFinish: (result) => {
      active = null;
      const xp = result.correct;
      store.addXp(xp, 'alphabet');
      quizResults(result, xp);
    },
  });
}

function page() {
  if (!root) return;
  sessionMode(false);
  clear(root);
  root.append(h('header', { class: 'x-head' },
    h('a', { class: 'x-back', href: '#/words', 'aria-label': 'Back to words' }, '←'),
    h('div', { class: 'x-head-text' },
      h('h1', { class: 'x-title' }, 'Alfabeti'),
      h('p', { class: 'x-sub' }, 'One letter, one sound — always.'))));

  if (!data || !data.letters.length) {
    root.append(h('div', { class: 'empty-state x-empty' },
      mascot('thinking', 110),
      h('h2', null, 'The alphabet is not here yet'),
      h('p', null, 'The letter chart could not be loaded. Check your connection and try again.'),
      h('button', { type: 'button', class: 'btn btn-primary', onclick: () => { data = null; load(); } }, 'Try again')));
    return;
  }

  const letters = data.letters;
  const best = Number(store.getFlag('alphabetBest')) || 0;
  root.append(
    data.intro ? mdEl(data.intro, 'ab-intro') : '',
    h('div', { class: 'ab-legend', 'aria-hidden': 'true' },
      h('span', { class: 'ab-key ab-key-vowel' }, 'vowel'),
      h('span', { class: 'ab-key ab-key-di' }, 'double letter'),
      h('span', { class: 'ab-key ab-key-tricky' }, 'tricky')),
    h('ol', { class: 'ab-grid' }, letters.map((l, i) => h('li', null, h('button', {
      type: 'button',
      class: `ab-cell${l.kind === 'vowel' ? ' is-vowel' : ''}${l.digraph ? ' is-di' : ''}${l.tricky ? ' is-tricky' : ''}`,
      'aria-label': `${l.letter}${l.digraph ? ', double letter' : ''}${l.tricky ? ', tricky' : ''}: ${l.sound || ''}`,
      onclick: () => { sfx.tap(); openLetter(letters, i); },
    }, h('span', { class: 'ab-cell-letter', lang: 'sq' }, cap(l.key)))))),
    h('section', { class: 'ab-quiz' },
      mascot('thinking', 76),
      h('div', { class: 'ab-quiz-text' },
        h('h2', null, 'Letter quiz'),
        h('p', null, best ? `10 quick questions · your best: ${best}/10` : '10 quick questions on sounds and double letters · up to 10 XP')),
      h('button', { type: 'button', class: 'btn btn-primary btn-wide', onclick: startQuiz }, 'Start the quiz')));
}

async function load() {
  const ticket = ++alive;
  if (!data) {
    clear(root).append(h('p', { class: 'x-loading', role: 'status' }, 'Opening the letter chart…'));
    try { data = clean(await loadJSON('alphabet.json')); } catch { data = null; }
  }
  if (ticket === alive && root) page();
}

export default {
  render(container) {
    root = container;
    return load();
  },
  canLeave: () => (active ? active.canLeave() : true),
  destroy() {
    alive += 1;
    if (active) { active.destroy(); active = null; }
    root = null;
  },
};
