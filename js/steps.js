// Cuts a lesson into small steps: a few words, practice, one piece of the rule, practice, …
import { normalize, albanianText } from './check.js';
import { speakable } from './speech-match.js';
import { shuffled, speakExercise } from './speaking.js';

const key = (s) => normalize(String(s || ''));

/** Cards teach and are not counted; everything else is an exercise. */
export const isCard = (step) => ['words', 'idea', 'rule', 'examples'].includes(step?.type);

// Roughly how high a card gets on a phone (375 px wide). A card should fit on one screen, or nearly.
const ROOM = 640;
const lines = (text, perLine) => String(text || '').split('\n').reduce((n, l) => n + (l.trim() ? Math.ceil(l.length / perLine) : 0.4), 0);
const introHeight = (rule) => 34 * lines(rule.title, 22) + 25 * lines(rule.intro, 44) + 30;
const examplesHeight = (list) => (list || []).reduce((n, x) => n + 62 + (x.note ? 20 : 0) + (String(x.sq).length > 28 ? 22 : 0), 0);
function sectionHeight(s) {
  const cols = s.table?.headers?.length || 1;
  const rows = (s.table?.rows || []).reduce((n, r) => n + 22 + 22 * Math.max(...r.map((c) => lines(c, Math.floor(46 / cols) - 2))), 0);
  return 60 + 25 * lines(s.body, 44) + (rows ? rows + 60 : 0);
}

/** One section of the rule as cards: the idea first if there is no room for it, the examples apart if they do not fit. */
function ruleSteps(rule, section, n, of) {
  const out = [];
  let used = sectionHeight(section);
  const intro = n === 1 && (rule.title || rule.intro);
  const together = intro && used + introHeight(rule) + examplesHeight(section.examples) <= ROOM;
  if (intro && !together) out.push({ type: 'idea', rule });
  if (together) used += introHeight(rule);
  const tip = n === of && rule.tip ? 40 + 23 * lines(rule.tip, 38) : 0;
  const examples = examplesHeight(section.examples);
  const split = examples > 0 && used + examples + tip > ROOM + 60;
  out.push({ type: 'rule', rule, section, n, of, intro: !!together, examples: !split, tip: !!tip && !split });
  if (split) out.push({ type: 'examples', rule, section, n, of, tip: !!tip });
  return out;
}

/** Which part an exercise belongs to: 0 = needs the words only, k = comes after section k of the rule. */
export function partOf(lesson, i) {
  const last = (lesson.rule?.sections || []).length;
  const n = Number(String(lesson.parts || '')[i]);
  return Number.isInteger(n) && n <= last ? n : last;
}

/** The new words, in one or two small groups. The first group is what the first matching exercise asks. */
function wordSteps(lesson, start) {
  const vocab = lesson.vocab || [];
  const card = (words, n, of) => ({ type: 'words', words, n, of });
  if (vocab.length <= 5) return [...(vocab.length ? [card(vocab, 1, 1)] : []), ...start];
  const match = start.find((e) => e.type === 'match');
  const asked = new Set((match?.pairs || []).map((p) => key(p.sq)));
  const first = vocab.filter((w) => asked.has(key(w.sq)));
  if (match && first.length === asked.size && vocab.length - first.length >= 2) {
    return [card(first, 1, 2), match, card(vocab.filter((w) => !first.includes(w)), 2, 2), ...start.filter((e) => e !== match)];
  }
  const half = Math.ceil(vocab.length / 2);
  return [card(vocab.slice(0, half), 1, 2), card(vocab.slice(half), 2, 2), ...start];
}

/** Sentences from the rule that no exercise of this lesson uses: new to say, but already seen. */
export function unusedExamples(lesson) {
  const used = new Set((lesson.exercises || []).map((e) => key(albanianText(e))));
  const out = [];
  (lesson.rule?.sections || []).forEach((s, i) => {
    for (const x of s.examples || []) {
      if (!x.en || !speakable(x.sq) || used.has(key(x.sq))) continue;
      used.add(key(x.sq));
      out.push({ sq: x.sq, en: x.en, part: i + 1 });
    }
  });
  return out;
}

/**
 * All steps of a lesson, in order.
 * say    0–2 sentences to say out loud
 * older  sentences of earlier lessons, best first: used when this lesson has none to spare
 */
export function lessonSteps(lesson, { say = 0, older = [], order = shuffled } = {}) {
  const exercises = lesson.exercises || [];
  const sections = lesson.rule?.sections || [];
  const parts = Array.from({ length: sections.length + 1 }, () => []);
  exercises.forEach((e, i) => parts[partOf(lesson, i)].push(e));

  const own = order(unusedExamples(lesson));
  const said = own.slice(0, 1);
  const other = own.find((s) => said[0] && s.part !== said[0].part);
  if (other) said.push(other);
  if (said.length < say && older.length) said.push({ ...older[0], part: sections.length });
  for (const s of said.slice(0, say)) parts[s.part].push(speakExercise(s));

  const steps = wordSteps(lesson, parts[0]);
  sections.forEach((section, i) => {
    steps.push(...ruleSteps(lesson.rule, section, i + 1, sections.length));
    steps.push(...parts[i + 1]);
  });
  return steps;
}

/** A sentence that was translated before is now only heard. `origin` is the exercise it was made from. */
export function asListening(ex) {
  if ((ex.type !== 'bank' && ex.type !== 'type') || ex.direction !== 'sq2en') return ex;
  const n = String(ex.prompt).trim().split(/\s+/).length;
  if (n < 2 || n > 6 || /[()]/.test(ex.prompt)) return ex;
  return { type: 'listen', sq: ex.prompt, en: ex.answer || ex.answers?.[0] || '', explain: ex.explain, origin: ex };
}

/** Doing a finished lesson again: no cards, another order, some sentences asked in another way. */
export function replaySteps(lesson, { say = 0, older = [], order = shuffled } = {}) {
  const out = [];
  for (const ex of shuffled(lesson.exercises || [])) out.push(out.at(-1)?.type !== 'listen' && Math.random() < 0.5 ? asListening(ex) : ex);
  const said = [...order(unusedExamples(lesson)), ...older].slice(0, say);
  said.forEach((s, i) => out.splice(Math.round(((i + 1) * out.length) / (said.length + 0.5)), 0, speakExercise(s)));
  return out;
}
