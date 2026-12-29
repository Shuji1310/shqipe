// Core logic tests. Usage: node tools/test-core.mjs
// Imports js/check.js and js/store.js with a tiny localStorage shim (no browser needed).
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

const mem = new Map();
globalThis.localStorage = {
  getItem: (k) => (mem.has(k) ? mem.get(k) : null),
  setItem: (k, v) => { mem.set(k, String(v)); },
  removeItem: (k) => { mem.delete(k); },
};

const check = await import('../js/check.js');
const store = await import('../js/store.js');

let passed = 0;
const pending = [];
function test(name, fn) {
  const fail = (e) => { console.log(`FAIL  ${name}\n      ${e.message}`); process.exitCode = 1; };
  try {
    const out = fn();
    if (out && typeof out.then === 'function') { pending.push(out.then(() => { passed++; console.log(`ok    ${name}`); }, fail)); return; }
    passed++;
    console.log(`ok    ${name}`);
  } catch (e) { fail(e); }
}

// ---------- check.js ----------
test('normalize: case, punctuation, spaces, curly quotes', () => {
  assert.equal(check.normalize('  Mirëmëngjes!  '), 'mirëmëngjes');
  assert.equal(check.normalize('Si   je ?'), 'si je');
  assert.equal(check.normalize('S’jam'), check.normalize("s'jam"));
  assert.equal(check.normalize('“Po,” tha.'), 'po tha');
});

test('checkText: exact match', () => {
  const r = check.checkText('mirëmëngjes.', ['Mirëmëngjes']);
  assert.equal(r.correct, true);
  assert.equal(r.almost, undefined);
});

test('checkText: missing diacritics → correct with reminder', () => {
  const r = check.checkText('miremengjes', ['Mirëmëngjes']);
  assert.equal(r.correct, true);
  assert.equal(r.almost, 'Watch the letters: Mirëmëngjes');
  assert.equal(check.checkText('cfare', ['Çfarë']).correct, true);
});

test('checkText: one-character typo on long answers only', () => {
  const r = check.checkText('Falemindrit', ['Faleminderit']);
  assert.equal(r.correct, true);
  assert.match(r.almost, /Faleminderit/);
  assert.equal(check.checkText('Mirmëngjes', ['Mirëmëngjes']).correct, true);
  assert.equal(check.checkText('kam', ['jam']).correct, false, 'short words get no typo tolerance');
  assert.equal(check.checkText('Unë kam student', ['Unë jam student']).correct, false);
  assert.equal(check.checkText('studente', ['student']).correct, false, 'endings are grammar, not typos');
  assert.equal(check.checkText('shtëpi', ['shtëpia']).correct, false);
  assert.equal(check.checkText('Falmndrit', ['Faleminderit']).correct, false, 'two typos are wrong');
});

test('checkText: several accepted answers, empty input, English contractions', () => {
  assert.equal(check.checkText('jam student', ['Unë jam student', 'Jam student']).correct, true);
  assert.equal(check.checkText('   ', ['po']).correct, false);
  assert.equal(check.checkText("I'm from Belgium", ['I am from Belgium'], { lang: 'en' }).correct, true);
  assert.equal(check.checkText('to work', ['to work (I work)'], { lang: 'en' }).correct, true);
});

test('checkExercise: mcq, fill, truefalse', () => {
  const mcq = { type: 'mcq', prompt: 'x', options: ['a', 'b', 'c'], answer: 1, explain: 'e' };
  assert.equal(check.checkExercise(mcq, 1).correct, true);
  assert.equal(check.checkExercise(mcq, 0).correct, false);
  assert.equal(check.checkExercise(mcq, 0).answer, 'b');
  const fill = { type: 'fill', sentence: 'Unë ___ mirë.', en: 'I am well.', options: ['jam', 'je', 'është'], answer: 0, explain: 'e' };
  assert.equal(check.checkExercise(fill, 0).correct, true);
  assert.equal(check.answerText(fill), 'Unë jam mirë.');
  const tf = { type: 'truefalse', statement: 's', answer: false, explain: 'e' };
  assert.equal(check.checkExercise(tf, false).correct, true);
  assert.equal(check.checkExercise(tf, true).correct, false);
});

test('checkExercise: bank, type, listen, match', () => {
  const bank = { type: 'bank', direction: 'en2sq', prompt: 'I am a student.', answer: 'Unë jam student', distractors: ['je', 'është'], explain: 'e' };
  assert.equal(check.checkExercise(bank, ['Unë', 'jam', 'student']).correct, true);
  assert.equal(check.checkExercise(bank, ['jam', 'Unë', 'student']).correct, false);
  assert.equal(check.checkExercise(bank, []).correct, false);
  const type = { type: 'type', direction: 'en2sq', prompt: 'Good morning', answers: ['Mirëmëngjes'], explain: 'e' };
  assert.equal(check.checkExercise(type, 'miremengjes').correct, true);
  const listen = { type: 'listen', sq: 'Si je?', en: 'How are you?', explain: 'e' };
  assert.equal(check.checkExercise(listen, 'si je').correct, true);
  assert.equal(check.checkExercise(listen, 'si jeni').correct, false);
  const match = { type: 'match', pairs: [{ sq: 'po', en: 'yes' }, { sq: 'jo', en: 'no' }] };
  assert.equal(check.checkExercise(match, { wrong: 1 }).correct, true);
  assert.equal(check.checkExercise(match, { wrong: 2 }).correct, false);
});

test('checkText: a typo never drops the negation or turns into another word', () => {
  // s'lexoj must not shrink to the one-letter typo "slexoj" → "lexoj"
  assert.equal(check.checkText('Sot lexoj', ["Sot s'lexoj", "Sot nuk lexoj"]).correct, false);
  assert.equal(check.checkText('Ajo zgjohet vonë', ["Ajo s'zgjohet vonë"]).correct, false);
  assert.equal(check.checkText('është', ["Ç'është"]).correct, false);
  assert.equal(check.checkText("Sot s'lexoj", ["Sot s'lexoj"]).correct, true);
  assert.equal(check.checkText('Sot slexoj', ["Sot s'lexoj"]).correct, true, 'a forgotten apostrophe is still fine');
  assert.equal(check.checkText("Sot s'lexj", ["Sot s'lexoj"]).correct, false, 'lexoj is too short for typo tolerance');
  assert.equal(check.checkText('aleminderit', ['Faleminderit']).correct, false, 'never at the first letter');
  assert.equal(check.checkText('Raleminderit', ['Faleminderit']).correct, false);

  // words of the course are words, not typos of each other
  const units = readdirSync(new URL('../content/units/', import.meta.url)).filter((n) => n.endsWith('.json'))
    .map((n) => JSON.parse(readFileSync(new URL(`../content/units/${n}`, import.meta.url), 'utf8')));
  const lexicon = check.buildLexicon(units);
  for (const w of ['shkova', 'shikova', 'lexoj', 'faleminderit', 'film']) assert.ok(lexicon.has(w), `lexicon has ${w}`);
  assert.ok(!lexicon.has('falemindrit'));
  assert.equal(check.checkText('shikova në Tiranë', ['Shkova në Tiranë']).correct, true, 'without a lexicon it slips through');
  check.setLexicon(lexicon);
  try {
    assert.equal(check.checkText('shikova në Tiranë', ['Shkova në Tiranë']).correct, false);
    assert.equal(check.checkText('Dje shkova një film', ['Dje shikova një film']).correct, false);
    assert.equal(check.checkExercise({ type: 'listen', sq: 'Dje shikova një film.', en: 'x' }, 'Dje shkova një film.').correct, false);
    assert.equal(check.checkText('Falemindrit', ['Faleminderit']).correct, true, 'real typos are still forgiven');
    assert.equal(check.checkText('Dje shikva një film', ['Dje shikova një film']).correct, true);
  } finally { check.setLexicon(); }
});

test('checkText: English contractions typed without the apostrophe', () => {
  const en = { lang: 'en' };
  assert.equal(check.checkText('im fine', ["I'm fine"], en).correct, true);
  assert.equal(check.checkText('I dont know', ["I don't know"], en).correct, true);
  assert.equal(check.checkText('Hes Dritan', ['He is Dritan'], en).correct, true);
  assert.equal(check.checkText('Im also a doctor', ["I'm also a doctor"], en).correct, true);
  assert.equal(check.checkText('Whats your age', ['What is your age?'], en).correct, true);
  assert.equal(check.checkText('Ive got a sister', ["I've got a sister"], en).correct, true);
  assert.equal(check.checkText('Theyre coming from the city', ['They are coming from the city'], en).correct, true);
  assert.equal(check.checkText('she doesnt work', ['She does not work'], en).correct, true);
  assert.equal(check.checkText('We were here', ['We are here'], en).correct, false, '"were" is not "we\'re"');
  assert.equal(check.checkText('I am well', ["I'll"], en).correct, false);
  assert.equal(check.checkText('im', ['im'], { lang: 'sq' }).correct, true, 'Albanian text is left alone');
  assert.equal(check.normalize('im', { lang: 'sq' }), 'im');
});

test('listenFallback (no Albanian voice): a word bank with one answer, and bankTokens', () => {
  const session = [
    { type: 'listen', sq: 'Nuk shikoj televizor.', en: "I don't watch TV.", explain: 'e' },
    { type: 'fill', sentence: 'Unë ___ mirë.', en: 'I am well.', options: ['jam', 'je', 'është'], answer: 0 },
    { type: 'bank', direction: 'en2sq', prompt: 'She reads a book.', answer: 'Ajo lexon një libër', distractors: ['je'] },
    { type: 'match', pairs: [{ sq: 'po', en: 'yes' }, { sq: 'jo', en: 'no' }] },
  ];
  const pool = check.englishPool(session);
  assert.ok(pool.includes('well') && pool.includes('book') && pool.includes('yes'));
  assert.ok(!pool.some((w) => /[.?!]/.test(w)), 'no punctuation on pool words');
  const t = check.listenFallback(session[0], pool);
  assert.deepEqual([t.type, t.direction, t.prompt, t.answer, t.explain], ['bank', 'sq2en', 'Nuk shikoj televizor.', "I don't watch TV", 'e']);
  assert.equal(t.distractors.length, 3);
  assert.ok(t.distractors.every((d) => !["i", "don't", 'watch', 'tv'].includes(d.toLowerCase())), 'distractors are not answer words');
  assert.deepEqual(check.listenFallback(session[0], pool), t, 'same exercise → same bank');
  assert.equal(check.checkExercise(t, ['I', "don't", 'watch', 'TV']).correct, true);
  assert.equal(check.checkExercise(t, ['I', 'watch', 'TV']).correct, false);
  assert.equal(check.bankTokens(t).length, 7);
  // alternatives and bracketed hints in the gloss
  assert.equal(check.listenFallback({ type: 'listen', sq: 'Mirëdita', en: 'Good day / hello' }).answer, 'Good day');
  assert.equal(check.listenFallback({ type: 'listen', sq: 'Kush është ky?', en: 'Who is this? (a man)' }).answer, 'Who is this');
  assert.equal(check.listenFallback({ type: 'listen', sq: 'Mirëdita', en: 'Good day' }).distractors.length, 3, 'works without a pool');
  const other = { type: 'mcq', prompt: 'p', options: ['a', 'b', 'c'], answer: 0 };
  assert.equal(check.listenFallback(other), other);

  const bank = { type: 'bank', direction: 'en2sq', prompt: 'I am a student.', answer: 'Unë jam student', distractors: ['je', 'është'] };
  const a = check.bankTokens(bank), b = check.bankTokens(bank);
  assert.deepEqual(a, b, 'same exercise → same order');
  assert.equal(a.length, 5);
  assert.notEqual(a.slice(0, 3).map((x) => x.text).join(' '), 'Unë jam student');
  assert.deepEqual(a.map((x) => x.text).sort(), ['Unë', 'jam', 'je', 'student', 'është'].sort());
});

test('starsFor', () => {
  assert.equal(check.starsFor(14, 14), 3);
  assert.equal(check.starsFor(13, 14), 3);
  assert.equal(check.starsFor(11, 14), 2);
  assert.equal(check.starsFor(6, 14), 1);
});

// ---------- store.js ----------
const DAY = 86400000;
let now = new Date(2026, 5, 10, 12, 0, 0).getTime(); // local noon
store._setNow(() => now);

const vocab = (n) => Array.from({ length: n }, (_, i) => ({ sq: `fjalë${i}`, en: `word${i}` }));
const lessonsOf = (u) => [1, 2, 3, 4].map((n) => ({ id: `${u}l${n}`, title: `L${n}`, vocab: vocab(3), exercises: [] }));
const course = { units: ['u01', 'u02', 'u03'].map((id) => ({ id, lessons: lessonsOf(id) })).concat([{ id: 'u04', missing: true }]) };
store.attachContent(course);
store.resetAll();

test('fresh state: unlocking', () => {
  assert.equal(store.isUnitUnlocked('u01'), true);
  assert.equal(store.isUnitUnlocked('u02'), false);
  assert.equal(store.isLessonUnlocked('u01l1'), true);
  assert.equal(store.isLessonUnlocked('u01l2'), false);
  assert.equal(store.isLessonDone('u01l1'), false);
  assert.equal(store.lessonStars('u01l1'), 0);
  assert.deepEqual(store.nextStep(), { type: 'lesson', unitId: 'u01', lessonId: 'u01l1' });
  assert.deepEqual(store.streak(), { current: 0, best: 0, doneToday: false });
  assert.equal(store.dailyGoal().today, 0);
});

test('completeLesson: XP, stars, SRS, unlock next lesson', () => {
  let changes = 0;
  const off = store.onChange(() => changes++);
  const wrongEx = { type: 'mcq', prompt: 'p', options: ['a', 'b', 'c'], answer: 0, explain: 'e' };
  const r = store.completeLesson('u01l1', { correct: 12, total: 14, mistakes: [{ exercise: wrongEx, given: 'b' }, wrongEx] });
  off();
  assert.equal(r.xp, 22, '10 + 1 per first-try correct');
  assert.equal(r.stars, 2);
  assert.ok(r.newAchievements.some((a) => a.id === 'first-lesson'));
  assert.ok(changes >= 1);
  assert.equal(store.getState().xp, 22);
  assert.equal(store.isLessonDone('u01l1'), true);
  assert.equal(store.lessonStars('u01l1'), 2);
  assert.equal(store.isLessonUnlocked('u01l2'), true);
  assert.equal(store.isLessonUnlocked('u01l3'), false);
  const items = store.srsItems();
  assert.equal(items.filter((i) => i.kind === 'word').length, 3);
  assert.equal(items.filter((i) => i.kind === 'exercise').length, 1, 'same wrong exercise is stored once');
  assert.ok(items.every((i) => i.box === 1));
  assert.equal(items.find((i) => i.kind === 'exercise').ref.type, 'mcq');
  assert.equal(items.find((i) => i.kind === 'word').ref.en, 'word0');
  assert.equal(store.srsDue().length, 0, 'nothing comes back on the same day');
  now += 1 * DAY;
  assert.equal(store.srsDue().length, 4, 'the next day it does');
  now -= 1 * DAY;
  assert.equal(store.knownWords().length, 3);
  assert.deepEqual([store.knownWords()[0].unitId, store.knownWords()[0].lessonId], ['u01', 'u01l1']);
  assert.deepEqual(store.streak(), { current: 1, best: 1, doneToday: true });
  assert.equal(store.dailyGoal().today, 22);
});

test('stars keep the best result', () => {
  assert.equal(store.completeLesson('u01l1', { correct: 14, total: 14, mistakes: [] }).stars, 3);
  assert.equal(store.completeLesson('u01l1', { correct: 5, total: 14, mistakes: [] }).stars, 1);
  assert.equal(store.lessonStars('u01l1'), 3);
  assert.ok(store.achievements().find((a) => a.id === 'perfect').earned);
});

test('SRS: boxes move 1→2→3 with intervals 1,3,7,16,35 days; wrong → box 1, tomorrow', () => {
  const id = store.srsItems().find((i) => i.kind === 'word').id;
  const xp0 = store.getState().xp;
  let r = store.srsAnswer(id, true);
  assert.equal(r.box, 2);
  assert.equal(r.due, now + 3 * DAY);
  assert.equal(store.getState().xp, xp0 + 1, '1 XP per review answer');
  assert.ok(!store.srsDue().some((i) => i.id === id));
  now += 1 * DAY;
  r = store.srsAnswer(id, true);
  assert.deepEqual([r.box, r.due], [3, now + 7 * DAY]);
  r = store.srsAnswer(id, true);
  assert.deepEqual([r.box, r.due], [4, now + 16 * DAY]);
  r = store.srsAnswer(id, true);
  assert.deepEqual([r.box, r.due], [5, now + 35 * DAY]);
  r = store.srsAnswer(id, true);
  assert.equal(r.box, 5, 'box 5 is the top');
  r = store.srsAnswer(id, false);
  assert.deepEqual([r.box, r.due], [1, now + 1 * DAY]);
  assert.equal(store.srsAnswer('nope', true), null);
});

test('streak: consecutive days grow it, a gap resets it', () => {
  assert.deepEqual(store.streak(), { current: 2, best: 2, doneToday: true }); // day 2 (review above)
  now += DAY;
  assert.deepEqual(store.streak(), { current: 2, best: 2, doneToday: false });
  store.addXp(5, 'test');
  assert.deepEqual(store.streak(), { current: 3, best: 3, doneToday: true });
  assert.ok(store.achievements().find((a) => a.id === 'streak-3').earned);
  now += 3 * DAY;
  assert.deepEqual(store.streak(), { current: 0, best: 3, doneToday: false });
  store.addXp(1, 'test');
  assert.deepEqual(store.streak(), { current: 1, best: 3, doneToday: true });
  assert.equal(store.dailyGoal().today, 1);
});

test('checkpoint: pass at >= 80 %, unlocks the next unit', () => {
  for (const n of [2, 3, 4]) store.completeLesson(`u01l${n}`, { correct: 14, total: 14, mistakes: [] });
  assert.deepEqual(store.nextStep(), { type: 'checkpoint', unitId: 'u01' });
  const xp0 = store.getState().xp;
  let r = store.completeCheckpoint('u01', { correct: 12, total: 16 });
  assert.equal(r.passed, false, '75 % fails');
  assert.equal(store.isUnitPassed('u01'), false);
  assert.equal(store.isUnitUnlocked('u02'), false);
  assert.equal(store.getState().xp, xp0);
  r = store.completeCheckpoint('u01', { correct: 13, total: 16 });
  assert.equal(r.passed, true, '81 % passes');
  assert.equal(r.xp, 20);
  assert.equal(r.testedOut, false);
  assert.equal(store.getState().xp, xp0 + 20);
  assert.equal(store.isUnitPassed('u01'), true);
  assert.equal(store.isUnitUnlocked('u02'), true);
  assert.equal(store.isUnitUnlocked('u03'), false);
  assert.equal(store.nextStep().lessonId, 'u02l1');
  store.completeCheckpoint('u01', { correct: 2, total: 16 });
  assert.equal(store.isUnitPassed('u01'), true, 'a later bad try never un-passes a unit');
  const exact = store.completeCheckpoint('u02', { correct: 4, total: 5 });
  assert.equal(exact.passed, true, 'exactly 80 % passes');
});

test('test out: passing a locked unit clears it and opens the next', () => {
  store.resetAll();
  assert.equal(store.isUnitUnlocked('u03'), false);
  const r = store.completeCheckpoint('u02', { correct: 16, total: 16 });
  assert.equal(r.testedOut, true);
  assert.equal(store.isUnitUnlocked('u02'), true);
  assert.equal(store.isUnitUnlocked('u03'), true);
  assert.equal(store.isLessonUnlocked('u01l4'), true, 'lessons of skipped units are open');
  assert.equal(store.isStoryUnlocked('u01'), true);
  assert.equal(store.isLessonUnlocked('u03l2'), false);
  assert.equal(store.nextStep().lessonId, 'u03l1');
  assert.ok(store.achievements().find((a) => a.id === 'test-out').earned);
});

test('story: opens after lesson 2, gives 8 XP', () => {
  store.resetAll();
  assert.equal(store.isStoryUnlocked('u01'), false);
  store.completeLesson('u01l1', { correct: 14, total: 14 });
  store.completeLesson('u01l2', { correct: 14, total: 14 });
  assert.equal(store.isStoryUnlocked('u01'), true);
  const xp0 = store.getState().xp;
  assert.equal(store.completeStory('u01').xp, 8);
  assert.equal(store.getState().xp, xp0 + 8);
  assert.equal(store.isStoryDone('u01'), true);
});

test('settings, persistence, export / import / reset', () => {
  assert.equal(store.settings().theme, 'auto');
  assert.equal(store.setSetting('theme', 'dark'), true);
  assert.equal(store.setSetting('theme', 'pink'), false);
  assert.equal(store.setSetting('nope', 1), false);
  store.setSetting('dailyTarget', 50);
  assert.equal(store.dailyGoal().target, 50);
  assert.equal(JSON.parse(mem.get('shqipe.v1')).settings.theme, 'dark', 'saved under the single key shqipe.v1');
  const backup = store.exportData();
  const xp = store.getState().xp;
  store.resetAll();
  assert.equal(store.getState().xp, 0);
  assert.equal(store.isLessonDone('u01l1'), false);
  assert.equal(store.settings().theme, 'auto');
  assert.equal(store.importData(backup), true);
  assert.equal(store.getState().xp, xp);
  assert.equal(store.isLessonDone('u01l1'), true);
  assert.equal(store.settings().theme, 'dark');
  assert.throws(() => store.importData('not json'));
  assert.throws(() => store.importData('{"hello":1}'));
  assert.equal(store.getState().xp, xp, 'a bad import leaves progress alone');
});

test('missing units and the end of the course', () => {
  store.resetAll();
  store.completeCheckpoint('u03', { correct: 16, total: 16 });
  assert.deepEqual(store.nextStep(), { type: 'soon', unitId: 'u04' });
  store.attachContent({ units: course.units.slice(0, 3) });
  assert.deepEqual(store.nextStep(), { type: 'done' });
  store.attachContent(course);
});

test('words repeated across lessons are one card, one list entry', () => {
  const dup = { units: [{ id: 'u01', lessons: [
    { id: 'u01l1', vocab: [{ sq: 'qytet', en: 'city, town' }, { sq: 'mik', en: 'friend (male)' }, { sq: 'verë', en: 'wine' }], exercises: [] },
    { id: 'u01l2', vocab: [{ sq: 'qytet', en: 'city, town' }, { sq: 'mik', en: 'friend' }, { sq: 'verë', en: 'summer' }, { sq: 'det', en: 'sea' }], exercises: [] },
  ] }] };
  store.attachContent(dup);
  store.resetAll();
  store.completeLesson('u01l1', { correct: 14, total: 14 });
  store.completeLesson('u01l2', { correct: 14, total: 14 });
  const words = store.knownWords();
  assert.deepEqual(words.map((w) => `${w.sq}/${w.en}`), ['qytet/city, town', 'mik/friend (male)', 'verë/wine', 'verë/summer', 'det/sea'],
    'qytet and mik once; verë twice because wine and summer are different words');
  const cards = store.srsItems().filter((i) => i.kind === 'word');
  assert.equal(cards.length, 5);
  assert.deepEqual(words.map((w) => w.srsId).sort(), cards.map((c) => c.id).sort(), 'every listed word points at its card');
  assert.equal(store.wordId('u01l2', 'qytet'), store.wordId('u01l1', 'qytet'));
  assert.notEqual(store.wordId('u01l2', 'verë'), store.wordId('u01l1', 'verë'));

  // a backup made before this rule had one card per lesson: they fold into one, keeping the best box
  const old = JSON.parse(store.exportData()).state;
  old.srs['w:u01l1:qytet'].box = 2;
  old.srs['w:u01l2:qytet'] = { ...old.srs['w:u01l1:qytet'], lessonId: 'u01l2', box: 4, due: 99 };
  old.srs['w:u01l2:mik'] = { ...old.srs['w:u01l1:mik'], lessonId: 'u01l2' };
  delete old.srs['w:u01l1:mik'];
  store.importData(JSON.stringify(old));
  const after = store.srsItems().filter((i) => i.kind === 'word');
  assert.equal(after.length, 5);
  assert.deepEqual([after.find((i) => i.id === 'w:u01l1:qytet').box, after.find((i) => i.id === 'w:u01l1:qytet').due], [4, 99]);
  assert.ok(after.some((i) => i.id === 'w:u01l1:mik') && !after.some((i) => i.id === 'w:u01l2:mik'));
  store.attachContent(course);
  store.resetAll();
});

test('a damaged save or backup cannot break the app', () => {
  const bad = {
    xp: 5,
    lessons: { u01l1: null, u01l2: { stars: 2, best: 1, times: 1 }, u01l3: 'x' },
    checkpoints: { u01: null, u02: 7, u03: { passed: true } },
    srs: { a: null, b: 'x', c: { kind: 'word' }, d: { kind: 'odd', ref: {} }, e: { kind: 'exercise', ref: { type: 'mcq' }, box: 'high', due: null }, f: { kind: 'word', ref: { sq: 'po', en: 'yes' }, box: 9, due: 5 } },
    stories: [], days: { '2026-06-10': 'many', '2026-06-11': 3 },
    streak: { current: 'x', best: -2, last: 7 }, counts: null,
    settings: { theme: 'pink', sound: 0, audioSpeed: 99, dailyTarget: 'lots', extra: 1 },
  };
  assert.equal(store.importData(JSON.stringify(bad)), true);
  assert.equal(store.isUnitUnlocked('u02'), true, 'u03 passed, broken entries ignored');
  assert.equal(store.isLessonDone('u01l1'), false);
  assert.equal(store.isLessonDone('u01l2'), true);
  assert.equal(store.isLessonUnlocked('u01l3'), true);
  assert.deepEqual(store.srsItems().map((i) => [i.id, i.box, i.due]), [['e', 1, 0], ['f', 5, 5]]);
  assert.equal(store.srsDue().length, 2);
  assert.deepEqual(store.streak(), { current: 0, best: 0, doneToday: false });
  assert.deepEqual(store.settings(), { theme: 'auto', sound: false, audioSpeed: 1.5, dailyTarget: 20, reminder: false, reminderHour: 19, speaking: true });
  assert.equal(store.dailyGoal().target, 20);
  assert.ok(Array.isArray(store.achievements()));
  store.addXp(1, 'test'); // achievements run over the cleaned state without throwing
  assert.equal(store.getState().xp, 6);

  // the same through a saved state read at start-up
  mem.set('shqipe.v1', JSON.stringify({ xp: 1, checkpoints: { u01: null }, srs: { a: null } }));
  return import('../js/store.js?fresh').then((fresh) => {
    assert.equal(fresh.isUnitUnlocked('u02'), false);
    assert.deepEqual(fresh.srsDue(), []);
  });
});

test('bank: alternative word orders in "alts" are accepted', async () => {
  const { checkExercise } = await import('../js/check.js');
  const ex = { type: 'bank', direction: 'en2sq', prompt: 'x', answer: 'Nesër do të shkoj', alts: ['Do të shkoj nesër'], distractors: ['dje', 'ti'] };
  assert.equal(checkExercise(ex, ['Do', 'të', 'shkoj', 'nesër']).correct, true);
  assert.equal(checkExercise(ex, ['Nesër', 'do', 'të', 'shkoj']).correct, true);
  assert.equal(checkExercise(ex, ['të', 'Do', 'shkoj', 'nesër']).correct, false);
});

test('word hints: exact and inflected forms find their meaning', async () => {
  const { buildGlossary, setGlossary, glossOf } = await import('../js/check.js');
  setGlossary(buildGlossary([{ lessons: [{ vocab: [{ sq: 'libër', en: 'book' }, { sq: 'vajzë', en: 'girl' }, { sq: 'mik, mike', en: 'friend' }], exercises: [] }] }]));
  assert.equal(glossOf('Libër.').en, 'book');
  assert.equal(glossOf('vajza').en, 'girl');
  assert.equal(glossOf('mike').en, 'friend');
  assert.equal(glossOf('xyz'), null);
});

test('reminder: only on days without practice, once, at a decent hour', async () => {
  await import('../reminder-core.js');
  const { decide } = globalThis.ShqipeReminder;
  const at = (hour) => new Date(2026, 11, 22, hour, 0);
  const base = { on: true, streak: 5, last: '2026-12-21', notified: null };
  assert.match(decide(base, at(18)).title, /5-day streak/);
  assert.equal(decide({ ...base, on: false }, at(18)), null);
  assert.equal(decide({ ...base, last: '2026-12-22' }, at(18)), null);
  assert.equal(decide({ ...base, notified: '2026-12-22' }, at(18)), null);
  assert.equal(decide(base, at(8)), null);
  assert.equal(decide(base, at(22)), null);
  assert.doesNotMatch(decide({ ...base, last: '2026-12-19' }, at(18)).title, /5-day/); // already lost
});

test("today's plan: only a lesson on day one, review first the day after", async () => {
  mem.clear();
  const s = await import('../js/store.js?plan');
  let now = new Date(2026, 11, 22, 12).getTime();
  s._setNow(() => now);
  const vocab = Array.from({ length: 9 }, (_, i) => ({ sq: 'fjalë' + i, en: 'word' + i }));
  s.attachContent({ units: [{ id: 'u01', lessons: [{ id: 'u01l1', vocab }, { id: 'u01l2', vocab: [] }] }] });
  const kinds = () => s.todayPlan().map((x) => x.kind + (x.done ? '+' : '-')).join(' ');
  assert.equal(kinds(), 'next-');
  s.completeLesson('u01l1', { correct: 14, total: 14 });
  assert.equal(kinds(), 'next+', 'the new words wait until tomorrow');
  now += 26 * 3600 * 1000;
  assert.equal(kinds(), 'review- next-');
  s.srsDue().forEach((i) => s.srsAnswer(i.id, true));
  assert.equal(kinds(), 'review+ next-');
  s.completeLesson('u01l2', { correct: 14, total: 14 });
  assert.equal(kinds(), 'review+ next+');
});

test('push: practised today means nothing to say; background check rests while pushes work', async () => {
  await import('../reminder-core.js');
  const { decide, decidePush } = globalThis.ShqipeReminder;
  const now = new Date(2026, 11, 22, 19, 5);
  const base = { on: true, streak: 5, last: '2026-12-21' };
  assert.match(decidePush(base, now).title, /5-day/);
  assert.match(decidePush({ ...base, notified: '2026-12-22' }, now).title, /5-day/);
  assert.equal(decidePush({ ...base, last: '2026-12-22' }, now), null);
  assert.equal(decidePush({ ...base, on: false }, now), null);
  assert.equal(decidePush({}, now), null);
  assert.equal(decide({ ...base, pushed: now.getTime() - 86400000 }, now), null);
  assert.ok(decide({ ...base, pushed: now.getTime() - 5 * 86400000 }, now));
});

test('push sender: encryption matches the RFC 8291 example', async () => {
  const { encrypt } = await import('./send-reminder.mjs');
  const out = encrypt('When I grow up, I want to be a watermelon', {
    p256dh: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4',
    auth: 'BTBZMqHH6r4Tts7J_aSIgg',
  }, { priv: Buffer.from('yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw', 'base64url'), salt: Buffer.from('DGv6ra1nlYgDCS1FRnbzlw', 'base64url') });
  assert.equal(out.toString('base64url'), 'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN');
});

test('push sender: right hour in the right time zone, summer and winter; bad codes refused', async () => {
  const { schedule, parseCode } = await import('./send-reminder.mjs');
  const c = { hour: 19, tz: 'Europe/Brussels' };
  assert.deepEqual(schedule(c, new Date('2026-12-22T18:04:00Z')), { due: true, day: '2026-12-22' });
  assert.equal(schedule(c, new Date('2026-12-22T17:34:00Z')).due, false);
  assert.equal(schedule(c, new Date('2026-07-01T17:04:00Z')).due, true);
  assert.equal(schedule(c, new Date('2026-12-22T21:04:00Z')).due, false);
  assert.throws(() => parseCode('hello'));
  assert.throws(() => parseCode('shqipe1.' + Buffer.from('{"h":19}').toString('base64url')));
});

test('speaking: real recogniser output is judged fairly', async () => {
  const { judge, speakable, numberWords } = await import('../js/speech-match.js');
  assert.equal(judge('Genti është nga Belgjika.', ['genti është nga belgjika']).ok, true);
  assert.equal(judge('Jam njëzet e pesë vjeç.', ['jam 25 vjeç']).ok, true);
  const half = judge('Dua një kafe me sheqer.', ['dua një kafe']);
  assert.equal(half.ok, false);
  assert.deepEqual(half.hits, [true, true, true, false, false]);
  assert.equal(judge('Makina është e kuqe.', ['lulja është e kuqe']).ok, false);
  assert.equal(judge('Dua një kafe.', []).ok, false);
  assert.equal(numberWords(21), 'njëzet e një');
  assert.equal(numberWords(14), 'katërmbëdhjetë');
  assert.equal(speakable('Dua një kafe, ju lutem.'), true);
  assert.equal(speakable('Kafe? Po, kafe tani.'), false);
  assert.equal(speakable('Si je?'), false);
});

test('verbs: every drill question is solvable, unambiguous and recorded', async () => {
  const v = await import('../js/verbs.js');
  const { verbs } = JSON.parse(readFileSync(new URL('../content/verbs.json', import.meta.url), 'utf8'));
  const clips = new Set(JSON.parse(readFileSync(new URL('../audio/index.json', import.meta.url), 'utf8')).a);
  check.addToLexicon(verbs.flatMap((x) => [...x.present, ...x.past, ...x.subj]));
  for (const known of [0, 1]) {
    const stats = new Proxy({}, { get: () => known });
    for (const verb of verbs) {
      assert.ok([verb.present, verb.past, verb.subj].every((r) => r.length === 6));
      const list = v.drill([verb], stats, ['present', 'past', 'future'], 99);
      assert.equal(list.length, 18);
      for (const q of list) {
        assert.ok(clips.has(check.audioKey(check.albanianText(q))), 'no clip: ' + check.albanianText(q));
        if (q.type === 'fill') { assert.equal(new Set(q.options).size, 4); assert.equal(check.checkExercise(q, q.answer).correct, true); } else for (const a of q.answers) assert.equal(check.checkExercise(q, a).correct, true);
      }
    }
  }
  const punoj = verbs.find((x) => x.sq === 'punoj');
  const we = v.drill([punoj], { 'punoj:past:3': 1 }, ['past'], 6, () => 0).find((q) => q.type === 'type');
  assert.equal(check.checkExercise(we, 'punuat').correct, false); // a real other form is not a typo
  assert.equal(check.checkExercise(we, 'ne punuam').correct, true);
  assert.equal(v.english(verbs[0], 'past', 3), 'we were');
  assert.equal(v.activeVerbs(verbs, {}, 'present').length, 4);
});

test('recording: batches are cut at the long pauses, doubtful ones refused', async () => {
  const { cut, spoken, believable, level } = await import('./record-gemini.mjs');
  const make = (...parts) => { const out = []; for (const [sec, amp] of parts) for (let i = 0; i < sec * 24000; i++) out.push(amp ? Math.round(amp * Math.sin(i / 8)) : 0); return Int16Array.from(out); };
  const voice = make([0.3, 0], [0.8, 9000], [0.2, 0], [0.5, 9000], [1.1, 0], [0.6, 7000], [0.9, 0], [1, 8000], [0.4, 0]);
  const parts = cut(voice, 3);
  assert.deepEqual(parts.map((p) => Math.round(p.length / 2400) / 10), [1.7, 0.8, 1.2]);
  assert.throws(() => cut(voice, 4));
  assert.throws(() => cut(make([1, 9000], [0.3, 0], [1, 9000]), 2));
  assert.equal(spoken('(about a bag) Nuk e dua.'), 'Nuk e dua.');
  assert.equal(spoken('i tij / e tij'), 'i tij, e tij');
  assert.equal(believable('po', 0.5), true);
  assert.equal(believable('po', 4), false);
  assert.equal(believable('Vitin e kaluar kishte shumë borë.', 0.6), false);
  assert.ok(Math.max(...level(parts[0])) <= 29000);
});

// ---------- fixes of v2.2 ----------
const realUnits = readdirSync(new URL('../content/units/', import.meta.url)).filter((n) => n.endsWith('.json')).sort()
  .map((n) => JSON.parse(readFileSync(new URL(`../content/units/${n}`, import.meta.url), 'utf8')));
/** A store of its own, as if the app had just been opened with this saved text. */
async function opened(name, saved) {
  mem.clear();
  if (saved !== undefined) mem.set('shqipe.v1', saved);
  const s = await import(`../js/store.js?${name}`);
  s.attachContent({ units: realUnits });
  return s;
}
await Promise.all(pending); // these share one storage: one after the other from here

const later = async (name, fn) => { test(name, fn); await Promise.all(pending); };

await later('lesson steps: nothing lost, words and rule before their exercises, no sentence to say twice', async () => {
  const { lessonSteps, replaySteps, isCard, unusedExamples } = await import('../js/steps.js');
  const same = (list) => list;
  const key = (s) => check.normalize(s);
  for (const lesson of realUnits.flatMap((u) => u.lessons)) {
    assert.equal(lesson.parts.length, lesson.exercises.length, lesson.id);
    const steps = lessonSteps(lesson, { say: 2, older: [{ sq: 'Unë jam mirë.', en: 'I am well.' }], order: same });
    const said = steps.filter((s) => s.type === 'speak');
    const asked = steps.filter((s) => !isCard(s) && s.type !== 'speak');
    assert.deepEqual(new Set(asked), new Set(lesson.exercises), lesson.id);
    assert.equal(asked.length, 14, lesson.id);
    assert.deepEqual(steps.filter((s) => s.type === 'words').flatMap((s) => s.words).map((w) => w.sq).sort(), lesson.vocab.map((w) => w.sq).sort(), lesson.id);
    assert.deepEqual(steps.filter((s) => s.type === 'rule').map((s) => s.section), lesson.rule.sections, lesson.id);
    assert.ok(isCard(steps[0]) && !isCard(steps.at(-1)), lesson.id);
    let part = 0;
    for (const s of steps) {
      if (s.type === 'rule') part = s.n;
      const i = lesson.exercises.indexOf(s);
      if (i >= 0) assert.equal(Number(lesson.parts[i]), part, `${lesson.id} exercise ${i + 1}`);
    }
    assert.ok(said.length >= 1 && said.length <= 2, `${lesson.id} says ${said.length}`);
    const used = new Set(asked.map((e) => key(check.albanianText(e))));
    for (const s of said) assert.ok(!used.has(key(s.sq)), `${lesson.id} repeats ${s.sq}`);
    assert.equal(lessonSteps(lesson).filter((s) => s.type === 'speak').length, 0);
    const again = replaySteps(lesson, { say: 1 });
    assert.ok(!again.some(isCard));
    assert.deepEqual(new Set(again.filter((e) => e.type !== 'speak').map((e) => e.origin || e)), new Set(lesson.exercises), lesson.id);
    assert.ok(again.every((e) => e.type !== 'listen' || (e.sq && e.en)));
    assert.ok(unusedExamples(lesson).every((s) => s.part >= 1));
  }
});

await later('practice picks what was not used lately; a reworded question is saved as the original', async () => {
  const s = await opened('recent');
  const plain = await import('../js/store.js');
  const { noteUsed, freshFirst } = await import('../js/recent.js');
  const items = ['Unë punoj.', 'Ti punon.', 'Ai punon.'].map((sq) => ({ sq }));
  noteUsed({ type: 'listen', sq: 'Ti punon.' });
  noteUsed({ type: 'listen', sq: 'Unë punoj.' });
  for (let i = 0; i < 20; i++) assert.deepEqual(freshFirst(items).map((x) => x.sq), ['Ai punon.', 'Ti punon.', 'Unë punoj.']);
  assert.ok(plain.getFlag('recent').length >= 2);
  const { asListening } = await import('../js/steps.js');
  const lesson = realUnits[5].lessons[0];
  const ex = lesson.exercises.find((e) => e.type === 'bank' && e.direction === 'sq2en');
  s.completeLesson(lesson.id, { correct: 12, total: 14, mistakes: [{ exercise: asListening(ex) }, { exercise: lesson.exercises.find((e) => e.type === 'match') }] });
  const saved = s.srsItems().filter((i) => i.kind === 'exercise');
  assert.deepEqual(saved.map((i) => i.ref), [ex]);
});

await later('failed checkpoint: the day is not done, a passed one is', async () => {
  const s = await opened('cp');
  s.completeCheckpoint('u01', { correct: 5, total: 16 });
  assert.equal(s.streak().doneToday, false);
  assert.equal(s.todayPlan().find((x) => x.kind === 'next').done, false);
  s.completeCheckpoint('u01', { correct: 16, total: 16 });
  assert.equal(s.todayPlan().find((x) => x.kind === 'next').done, true);
});

await later('cards come due by day; the streak survives a date that goes back', async () => {
  const s = await opened('days');
  let now = new Date(2026, 5, 10, 19, 20).getTime();
  s._setNow(() => now);
  s.completeLesson('u01l1', { correct: 14, total: 14 });
  const n = s.srsItems().length;
  assert.equal(s.srsDue().length, 0);
  now = new Date(2026, 5, 10, 23, 59).getTime();
  assert.equal(s.srsDue().length, 0, 'not on the same day');
  now = new Date(2026, 5, 11, 7, 0).getTime();
  assert.equal(s.srsDue().length, n, 'the whole next day');
  s.addXp(5);
  assert.equal(s.streak().current, 2);
  now = new Date(2026, 5, 10, 22, 0).getTime(); // flew west
  assert.deepEqual(s.streak(), { current: 2, best: 2, doneToday: true });
  s.addXp(5);
  assert.equal(s.streak().current, 2);
  now = new Date(2026, 5, 12, 12, 0).getTime();
  s.addXp(5);
  assert.equal(s.streak().current, 3);
  now = new Date(2026, 5, 1, 12, 0).getTime(); // a wrong date in the future does not count for ever
  assert.equal(s.streak().doneToday, false);
});

await later('saved mistakes follow corrections of the course', async () => {
  const s = await opened('mistakes');
  const lesson = realUnits.flatMap((u) => u.lessons).find((l) => l.exercises.some((e) => e.alts));
  const live = lesson.exercises.find((e) => e.alts);
  const old = { ...live, explain: 'old text' };
  delete old.alts;
  s.completeLesson(lesson.id, { correct: 12, total: 14, mistakes: [old, { type: 'mcq', prompt: 'gone', options: ['a', 'b', 'c'], answer: 0 }, lesson.exercises.find((e) => e !== live)] });
  const cards = () => s.srsItems().filter((i) => i.kind === 'exercise');
  assert.equal(cards().length, 3);
  s.attachContent({ units: realUnits });
  assert.equal(cards().length, 2, 'the question that is gone went');
  assert.ok(cards().some((i) => check.checkExercise(i.ref, live.alts[0]).correct));
  s.attachContent({ units: realUnits.map((u) => ({ id: u.id, missing: true })) });
  assert.equal(cards().length, 2, 'a unit that did not load costs nothing');
});

await later('a backup leaves the facts about the other device behind', async () => {
  const s = await opened('import');
  s.setFlag('noAlbanianSpeech', 5); s.setFlag('pushTodo', true); s.setFlag('gameBest', 70); s.setSetting('reminder', true);
  const backup = s.exportData();
  s.resetAll();
  s.setFlag('pushCode', 9);
  s.importData(backup);
  assert.deepEqual([s.getFlag('noAlbanianSpeech'), s.getFlag('pushTodo'), s.getFlag('pushCode'), s.getFlag('gameBest'), s.settings().reminder], [undefined, undefined, 9, 70, false]);
});

await later('a save that cannot be read is kept, not overwritten', async () => {
  const s = await opened('damaged', '{"xp":99,"les');
  assert.equal(s.loadFailed(), true);
  s.addXp(1);
  assert.equal(JSON.parse(mem.get('shqipe.v1')).xp, 1);
  assert.equal(s.damagedCopy(), '{"xp":99,"les');
  s.resetAll();
  assert.equal(s.damagedCopy(), null, 'reset deletes everything');
  assert.equal((await opened('new')).loadFailed(), false);
});

await later('two open copies: the one that comes back takes over the newer progress', async () => {
  const tab = await opened('tab');
  tab.addXp(5);
  const app = await import('../js/store.js?app');
  app.attachContent({ units: realUnits });
  app.completeLesson('u01l1', { correct: 14, total: 14 });
  assert.equal(tab.refresh(), true);
  assert.equal(tab.refresh(), false);
  tab.addXp(1);
  const saved = JSON.parse(mem.get('shqipe.v1'));
  assert.equal(saved.xp, 5 + 24 + 1);
  assert.ok(saved.lessons.u01l1);
});

await later('review: never two right answers, and every right one is accepted', async () => {
  const s = await opened('review');
  for (const l of realUnits.flatMap((u) => u.lessons)) s.completeLesson(l.id, { correct: 14, total: 14 });
  const pool = s.knownWords();
  const word = (sq) => pool.find((w) => w.sq === sq);
  const { wordExercise } = await import('../js/screens/review.js');
  const right = (a, b) => check.alsoRight(word(a), word(b));
  assert.ok(right('përshëndetje', 'tungjatjeta') && right('përshëndetje', 'mirëdita') && right('te', 'tek') && right('ju lutem', 'të lutem'));
  assert.ok(!right('im', 'ime') && !right('ai', 'ka') && !right('në', 'për') && !right('të lutem', 'ju lutem') && !right('ti', 'ju'));
  for (const w of pool) {
    for (const turn of [0, 1]) for (let i = 0; i < 5; i++) {
      const e = wordExercise(w, pool, turn);
      if (e.type !== 'mcq') continue;
      const wrong = e.options.filter((_, k) => k !== e.answer).map((o) => pool.filter((x) => x[turn ? 'sq' : 'en'] === o));
      assert.ok(wrong.every((list) => list.some((x) => !check.confusable(w, x))), `${w.sq}: ${e.options.join(' | ')}`);
    }
  }
});

await later('push: quiet at night and after a flight west', async () => {
  const { decide, decidePush } = globalThis.ShqipeReminder;
  const s = { on: true, streak: 6, last: '2026-12-24' };
  assert.equal(decidePush(s, new Date(2026, 11, 25, 0, 40)), null);
  assert.ok(decidePush(s, new Date(2026, 11, 25, 7, 5)));
  assert.equal(decidePush(s, new Date(2026, 11, 23, 19, 5)), null);
  assert.equal(decide(s, new Date(2026, 11, 23, 19, 5)), null);
});

await later('recording: a small batch that fails does not block the others', async () => {
  const { nextBatch, giveBack } = await import('./record-gemini.mjs');
  const q = Array.from({ length: 20 }, (_, i) => ({ key: `k${i}`, text: 'fjalë' }));
  const log = { size: 4 };
  const done = [];
  let asked = 0;
  while (q.length && asked < 50) {
    asked += 1;
    const b = nextBatch(q, log);
    if (b.length > 1 && b.some((x) => x.key === 'k1')) giveBack(b, q, log); else done.push(...b.map((x) => x.key));
  }
  assert.equal(new Set(done).size, 20);
  assert.equal(asked, 1 + 4 + 4);
  assert.deepEqual(done.slice(-4), ['k0', 'k1', 'k2', 'k3'], 'the difficult ones come last, one by one');
});

await later('service worker: every app file is in its list and exists', async () => {
  const sw = readFileSync(new URL('../sw.js', import.meta.url), 'utf8');
  const shell = [...sw.slice(sw.indexOf('const SHELL'), sw.indexOf('const CONTENT')).matchAll(/'([^']+)'/g)].map((m) => m[1]);
  for (const f of shell) if (f !== './') readFileSync(new URL(`../${f}`, import.meta.url)); // one missing file would stop every update
  for (const d of ['js', 'js/screens', 'css']) for (const f of readdirSync(new URL(`../${d}/`, import.meta.url))) if (/\.(js|css)$/.test(f)) assert.ok(shell.includes(`${d}/${f}`), `${d}/${f} is not in SHELL`);
});

await Promise.all(pending);
console.log(process.exitCode ? '\nSOME TESTS FAILED' : `\nall ${passed} tests passed`);
