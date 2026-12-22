// Lists every Albanian text the app can speak. Usage: node tools/audio-list.mjs > list.json
// Output: [{ voice: 'a' | 'i', key, text }]  (a = Anila, female; i = Ilir, male — used for male story speakers)
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { audioKey, audioText, albanianText } from '../js/check.js';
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

for (const id of read('index.json').units) {
  const u = read(`units/${id}.json`);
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

process.stdout.write(JSON.stringify([...out.values()]));
