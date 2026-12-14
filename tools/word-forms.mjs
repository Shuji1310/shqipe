// Lists every Albanian word form the app can show in an exercise prompt, with one example sentence each.
// Usage: node tools/word-forms.mjs > forms.json   ->  [{ w, ex }]
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { normalize, albanianText } from '../js/check.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => JSON.parse(readFileSync(join(root, 'content', p), 'utf8'));
const forms = new Map();
const NAMES = new Set(['arta', 'besa', 'drita', 'teuta', 'agim', 'agimi', 'dritan', 'dritani', 'genti', 'luan', 'luani', 'tom']);
function add(text) {
  if (!text) return;
  for (const raw of String(text).replace(/\([^)]*\)/g, ' ').split(/\s+/)) {
    const w = normalize(raw, { lang: 'sq' }).replace(/\s+/g, '');
    if (!w || !/\p{L}/u.test(w) || /\d/.test(w) || NAMES.has(w) || w === '___') continue;
    if (!forms.has(w)) forms.set(w, String(text).trim());
  }
}
const ex = (e) => {
  add(albanianText(e)); add(e.sq);
  if (e.type === 'fill') add(e.sentence.replace('___', e.options[e.answer]));
  if (e.type === 'match') e.pairs.forEach((p) => add(p.sq));
  if (e.type === 'bank' && e.direction === 'en2sq') e.distractors.forEach(add);
  if (e.type === 'fill') e.options.forEach(add);
};
for (const id of read('index.json').units) {
  const u = read(`units/${id}.json`);
  for (const l of u.lessons) {
    l.vocab.forEach((v) => add(v.sq));
    for (const s of l.rule.sections) (s.examples || []).forEach((x) => add(x.sq));
    l.exercises.forEach(ex);
  }
  u.checkpoint.exercises.forEach(ex);
  u.story.lines.forEach((x) => add(x.sq));
}
for (const c of read('phrasebook.json').categories) c.phrases.forEach((p) => add(p.sq));
process.stdout.write(JSON.stringify([...forms].sort((a, b) => a[0].localeCompare(b[0], 'sq')).map(([w, e]) => ({ w, ex: e }))));
