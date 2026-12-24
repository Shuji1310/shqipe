// Lists every Albanian text the app can speak. Usage: node tools/audio-list.mjs > list.json
// Output: [{ voice: 'a' | 'i', key, text }]  (a = Aoede, female; i = Charon, male — used for male story speakers)
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { audioKey, audioText, albanianText, bankTokens, buildGlossary, setGlossary, setWordForms, glossOf, wordSound } from '../js/check.js';
import { phrase } from '../js/verbs.js';
import { lessonSentences } from '../js/speaking.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => JSON.parse(readFileSync(join(root, 'content', p), 'utf8'));
export const MALE_SPEAKERS = ['Agim', 'Dritan', 'Genti', 'Luan', 'Tom', 'Kamerieri', 'Shitësi'];

const out = new Map();
const seenKeys = new Map();
function add(text, voice = 'a') {
  const t = audioText(text);
  if (!t || !/\p{L}/u.test(t)) return;
  const key = audioKey(t);
  const prev = seenKeys.get(key);
  if (prev && prev !== t) throw new Error(`hash collision: "${prev}" vs "${t}"`);
  seenKeys.set(key, t);
  out.set(voice + ':' + key, { voice, key, text: t });
}
function addExercise(e) {
  add(albanianText(e));
  if (e.sq) add(e.sq);
  if (e.type === 'match') e.pairs.forEach((p) => add(p.sq));
}

const units = read('index.json').units.map((id) => read(`units/${id}.json`));
for (const u of units) {
  for (const l of u.lessons) {
    for (const s of l.rule.sections) (s.examples || []).forEach((x) => add(x.sq));
    l.vocab.forEach((v) => add(v.sq));
    l.exercises.forEach(addExercise);
    lessonSentences(l).forEach((x) => add(x.sq));
  }
  u.checkpoint.exercises.forEach(addExercise);
  for (const line of u.story.lines) {
    add(line.sq);
    if (MALE_SPEAKERS.includes(line.speaker)) add(line.sq, 'i');
  }
  (u.story.questions || []).forEach(addExercise);
}
for (const v of read('verbs.json').verbs) for (const t of ['present', 'past', 'future']) for (let p = 0; p < 6; p++) add(phrase(v, t, p));
for (const l of read('alphabet.json').letters) add(l.word);
for (const c of read('phrasebook.json').categories) c.phrases.forEach((p) => add(p.sq));
['Mirëdita!', 'Mirëdita! Unë jam Shqipe.'].forEach((t) => add(t));
add('Mirëdita! Unë jam Shqipe.', 'i');

// Last, so the course comes first: the words that can be tapped inside a sentence, and the tiles of the word bank.
setGlossary(buildGlossary(units));
setWordForms(read('glossary.json'));
const words = (text) => String(text ?? '').split(/\s+/).forEach((w) => { if (glossOf(w)) add(wordSound(w)); });
function addWords(e) {
  words(e.sq); words(albanianText(e));
  if (e.type === 'bank' && e.direction === 'en2sq') bankTokens(e).forEach((t) => add(wordSound(t.text)));
}
for (const u of units) {
  for (const l of u.lessons) { l.exercises.forEach(addWords); lessonSentences(l).forEach((x) => words(x.sq)); }
  u.checkpoint.exercises.forEach(addWords);
  (u.story.questions || []).forEach(addWords);
}

process.stdout.write(JSON.stringify([...out.values()]));
