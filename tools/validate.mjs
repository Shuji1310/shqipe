// Content validator. Usage: node tools/validate.mjs [content/units/u01.json ...]
// With no arguments it checks every unit listed in content/index.json.
import { readFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
let files = process.argv.slice(2);
if (!files.length) {
  const idx = JSON.parse(readFileSync(join(root, 'content/index.json'), 'utf8'));
  files = idx.units.map((u) => join(root, 'content/units', u + '.json'));
}

const TYPES = ['mcq', 'bank', 'type', 'fill', 'match', 'listen', 'truefalse'];
let errors = 0;
let warnings = 0;
const err = (f, where, msg) => { errors++; console.log(`ERROR ${f} ${where}: ${msg}`); };
const warn = (f, where, msg) => { warnings++; console.log(`warn  ${f} ${where}: ${msg}`); };
const str = (v) => typeof v === 'string' && v.trim().length > 0;
const norm = (s) => s.toLowerCase().replace(/[.,!?;:"“”'’()–-]/g, ' ').replace(/\s+/g, ' ').trim();

function checkExercise(f, where, e, { allowMatch = true } = {}) {
  if (!e || !TYPES.includes(e.type)) return err(f, where, `bad type ${e && e.type}`);
  if (e.type !== 'match' && !str(e.explain)) err(f, where, 'missing explain');
  switch (e.type) {
    case 'mcq':
    case 'fill': {
      if (e.type === 'mcq' && !str(e.prompt)) err(f, where, 'mcq needs prompt');
      if (e.type === 'fill') {
        if (!str(e.sentence) || (e.sentence.match(/___/g) || []).length !== 1) err(f, where, 'fill needs exactly one ___');
        if (!str(e.en)) err(f, where, 'fill needs en');
      }
      if (!Array.isArray(e.options) || e.options.length < 3 || e.options.length > 4) err(f, where, 'needs 3-4 options');
      else {
        if (new Set(e.options.map(norm)).size !== e.options.length) err(f, where, 'duplicate options');
        if (!Number.isInteger(e.answer) || e.answer < 0 || e.answer >= e.options.length) err(f, where, 'answer index out of range');
      }
      break;
    }
    case 'bank': {
      if (!['en2sq', 'sq2en'].includes(e.direction)) err(f, where, 'bad direction');
      if (!str(e.prompt) || !str(e.answer)) err(f, where, 'bank needs prompt and answer');
      else if (/[.!?]$/.test(e.answer.trim())) err(f, where, 'bank answer must not end in punctuation');
      if (!Array.isArray(e.distractors) || e.distractors.length < 2 || e.distractors.length > 4) err(f, where, 'needs 2-4 distractors');
      else if (e.distractors.some((d) => !str(d) || /\s/.test(d.trim()))) err(f, where, 'distractors must be single words');
      else if (str(e.answer)) {
        const toks = e.answer.split(/\s+/).map(norm);
        if (e.distractors.some((d) => toks.includes(norm(d)))) warn(f, where, 'distractor equals an answer token');
        if (toks.length < 2) warn(f, where, 'bank answer has a single token');
        if (e.alts !== undefined) {
          const key = (s) => s.split(/\s+/).map(norm).sort().join(' ');
          if (!Array.isArray(e.alts) || e.alts.some((x) => !str(x))) err(f, where, 'alts must be a list of sentences');
          else e.alts.forEach((x) => {
            if (key(x) !== key(e.answer)) err(f, where, `alt "${x}" does not use the same words as the answer`);
            if (/[.!?]$/.test(x.trim())) err(f, where, 'alt must not end in punctuation');
            if (e.distractors.length && norm(x) === norm(e.answer)) err(f, where, 'alt equals the answer');
          });
        }
      }
      break;
    }
    case 'type': {
      if (!['en2sq', 'sq2en'].includes(e.direction)) err(f, where, 'bad direction');
      if (!str(e.prompt)) err(f, where, 'type needs prompt');
      if (!Array.isArray(e.answers) || !e.answers.length || e.answers.some((a) => !str(a))) err(f, where, 'type needs answers[]');
      else if (e.answers[0].split(/\s+/).length > 6) warn(f, where, 'typed answer is long');
      break;
    }
    case 'match': {
      if (!allowMatch) err(f, where, 'match not allowed here');
      if (!Array.isArray(e.pairs) || e.pairs.length < 4 || e.pairs.length > 5) err(f, where, 'match needs 4-5 pairs');
      else {
        if (e.pairs.some((p) => !str(p.sq) || !str(p.en))) err(f, where, 'pair needs sq and en');
        else {
          if (new Set(e.pairs.map((p) => norm(p.sq))).size !== e.pairs.length) err(f, where, 'duplicate sq in pairs');
          if (new Set(e.pairs.map((p) => norm(p.en))).size !== e.pairs.length) err(f, where, 'duplicate en in pairs');
        }
      }
      break;
    }
    case 'listen': {
      if (!str(e.sq) || !str(e.en)) err(f, where, 'listen needs sq and en');
      else if (e.sq.split(/\s+/).length > 6) warn(f, where, 'listen text longer than 6 words');
      break;
    }
    case 'truefalse': {
      if (!str(e.statement) || typeof e.answer !== 'boolean') err(f, where, 'truefalse needs statement and boolean answer');
      break;
    }
  }
}

function exerciseText(e) {
  return norm(JSON.stringify(e));
}

for (const file of files) {
  const f = file.replace(/\\/g, '/').split('/').pop();
  if (!existsSync(file)) { err(f, '', 'file missing'); continue; }
  let u;
  try { u = JSON.parse(readFileSync(file, 'utf8')); } catch (e) { err(f, '', 'invalid JSON: ' + e.message); continue; }
  const id = f.replace('.json', '');
  if (u.id !== id) err(f, 'id', `must be ${id}`);
  for (const k of ['place', 'title', 'subtitle', 'emoji', 'color', 'cefr']) if (!str(u[k])) err(f, k, 'missing');
  if (!u.culture || !str(u.culture.title) || !str(u.culture.text)) err(f, 'culture', 'missing title/text');
  if (!Array.isArray(u.lessons) || u.lessons.length !== 4) err(f, 'lessons', 'need exactly 4 lessons');
  (u.lessons || []).forEach((l, li) => {
    const w = `lesson ${li + 1}`;
    if (l.id !== `${id}l${li + 1}`) err(f, w, `id must be ${id}l${li + 1}`);
    if (!str(l.title) || !str(l.goal)) err(f, w, 'missing title/goal');
    const r = l.rule;
    if (!r || !str(r.title) || !str(r.intro) || !Array.isArray(r.sections) || !r.sections.length) err(f, w, 'rule needs title, intro, sections');
    else r.sections.forEach((s, si) => {
      if (!str(s.heading) || !str(s.body)) err(f, `${w} rule section ${si + 1}`, 'needs heading and body');
      if (/<[a-z][^>]*>/i.test(s.body || '')) err(f, `${w} rule section ${si + 1}`, 'no HTML in body');
      if (s.table) {
        const t = s.table;
        if (!Array.isArray(t.headers) || !Array.isArray(t.rows) || t.rows.some((row) => !Array.isArray(row) || row.length !== t.headers.length)) err(f, `${w} rule section ${si + 1}`, 'table rows must match headers');
      }
      if (s.examples && s.examples.some((x) => !str(x.sq) || !str(x.en))) err(f, `${w} rule section ${si + 1}`, 'examples need sq and en');
    });
    if (!Array.isArray(l.vocab) || l.vocab.length < 7 || l.vocab.length > 10) err(f, w, `need 7-10 vocab items (has ${l.vocab ? l.vocab.length : 0})`);
    else {
      l.vocab.forEach((v, vi) => {
        if (!str(v.sq) || !str(v.en)) err(f, `${w} vocab ${vi + 1}`, 'needs sq and en');
        if (v.gender && !['m', 'f', 'n'].includes(v.gender)) err(f, `${w} vocab ${vi + 1}`, 'bad gender');
      });
    }
    const ex = l.exercises;
    const last = r && Array.isArray(r.sections) ? r.sections.length : 0;
    if (!/^\d+$/.test(l.parts || '') || l.parts.length !== (ex || []).length || [...l.parts].some((d) => Number(d) > last)) err(f, w, 'parts needs one digit per exercise: 0 = words only, k = after rule section k');
    if (!Array.isArray(ex) || ex.length !== 14) { err(f, w, `need exactly 14 exercises (has ${ex ? ex.length : 0})`); }
    if (Array.isArray(ex)) {
      ex.forEach((e, ei) => checkExercise(f, `${w} ex ${ei + 1}`, e));
      const count = (t) => ex.filter((e) => e.type === t).length;
      if (new Set(ex.map((e) => e.type)).size < 5) err(f, w, 'need at least 5 exercise types');
      if (count('match') > 2) err(f, w, 'max 2 match');
      if (count('truefalse') > 2) err(f, w, 'max 2 truefalse');
      if (count('bank') < 2) err(f, w, 'min 2 bank');
      if (count('type') < 2) err(f, w, 'min 2 type');
      if (count('listen') < 1) err(f, w, 'min 1 listen');
      const answers = ex.filter((e) => e.type === 'mcq' || e.type === 'fill').map((e) => e.answer);
      if (answers.length >= 4 && new Set(answers).size === 1) warn(f, w, 'correct option is always at the same position');
      const texts = ex.map(exerciseText);
      (l.vocab || []).forEach((v) => {
        if (!str(v.sq)) return;
        const key = norm(v.sq.split(/[,(/]/)[0]);
        const n = texts.filter((t) => t.includes(key)).length;
        if (n < 2) warn(f, w, `vocab "${v.sq}" used in ${n} exercise(s)`);
      });
    }
  });
  const s = u.story;
  if (!s || !str(s.title) || !Array.isArray(s.lines) || s.lines.length < 6) err(f, 'story', 'needs title and at least 6 lines');
  else {
    if (s.lines.some((x) => !str(x.speaker) || !str(x.sq) || !str(x.en))) err(f, 'story', 'lines need speaker, sq, en');
    if (!Array.isArray(s.questions) || s.questions.length < 3 || s.questions.length > 4) err(f, 'story', 'needs 3-4 questions');
    else s.questions.forEach((q, qi) => {
      if (!['mcq', 'truefalse'].includes(q.type)) err(f, `story q ${qi + 1}`, 'must be mcq or truefalse');
      checkExercise(f, `story q ${qi + 1}`, q);
    });
  }
  const c = u.checkpoint;
  if (!c || !Array.isArray(c.exercises) || c.exercises.length !== 16) err(f, 'checkpoint', `needs exactly 16 exercises (has ${c && c.exercises ? c.exercises.length : 0})`);
  else c.exercises.forEach((e, ei) => checkExercise(f, `checkpoint ex ${ei + 1}`, e, { allowMatch: false }));
}

console.log(`\n${files.length} file(s): ${errors} error(s), ${warnings} warning(s)`);
process.exit(errors ? 1 : 0);
