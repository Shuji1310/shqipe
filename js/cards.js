// The teaching cards inside a lesson: a few new words, or one piece of the rule.
import { h, mdEl, ruleSection, ruleTip, speakerButton } from './ui.js';
import { speak } from './audio.js';

const GENDER = { m: 'masculine', f: 'feminine', n: 'neuter' };

export function wordList(words) {
  return h('ul', { class: 'lw-list' }, words.map((w) => h('li', { class: 'lw-row' },
    h('button', { type: 'button', class: 'lw-main', 'aria-label': `${w.sq}: ${w.en}. Listen`, onclick: () => speak(w.sq) },
      h('span', { class: 'lw-emoji', 'aria-hidden': 'true' }, w.emoji || '🔤'),
      h('span', { class: 'lw-text' },
        h('span', { class: 'lw-line' }, h('span', { class: 'lw-sq', lang: 'sq' }, w.sq), w.pron ? h('span', { class: 'lw-pron' }, w.pron) : null),
        h('span', { class: 'lw-en' }, w.en, GENDER[w.gender] ? h('span', { class: `lw-gender gender-${w.gender}` }, GENDER[w.gender]) : null),
        w.note ? h('span', { class: 'lw-note' }, w.note) : null)),
    speakerButton(w.sq, { size: 'sm', label: `Listen: ${w.sq}` }))));
}

/** -> { el, label } for a step of js/steps.js */
export function cardFor(step) {
  if (step.type === 'words') {
    return {
      label: 'Practise these words',
      el: h('div', { class: 'card-page' },
        h('p', { class: 'page-kicker' }, step.of > 1 ? `New words · ${step.n} of ${step.of}` : 'New words'),
        h('h1', { class: 'card-title' }, step.n === 1 ? 'Learn these words' : 'And these words'),
        h('p', { class: 'words-hint' }, 'Tap a word to hear it, then say it yourself.'),
        wordList(step.words)),
    };
  }
  const { rule, section, n, of } = step;
  const title = [rule.title ? h('h1', { class: 'rule-title' }, rule.title) : null, rule.intro ? mdEl(rule.intro, 'rule-intro') : null];
  if (step.type === 'idea') return { label: 'Show me how', el: h('div', { class: 'card-page rule-page' }, h('p', { class: 'page-kicker' }, 'The rule'), title) };
  const kicker = h('p', { class: 'page-kicker' }, of > 1 ? `The rule · part ${n} of ${of}` : 'The rule');
  const examplesOnly = step.type === 'examples';
  return {
    label: 'Got it',
    el: h('div', { class: 'card-page rule-page' }, kicker,
      step.intro ? title : null,
      ruleSection(examplesOnly ? { heading: 'Examples', examples: section.examples } : step.examples ? section : { ...section, examples: null }),
      step.tip ? ruleTip(rule.tip) : null),
  };
}
