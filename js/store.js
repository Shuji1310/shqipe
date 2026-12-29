// State, XP, streak, unlocking, spaced repetition. No DOM access — importable under node.
import { hashString, starsFor, normalize } from './check.js';
import { android } from './native.js';

const KEY = 'shqipe.v1';
export const SRS_INTERVALS = [1, 3, 7, 16, 35]; // days, for Leitner boxes 1..5: never twice on the same day
export const PASS_MARK = 0.8;

let clock = () => Date.now();
/** Test hook: replace the clock. Pass nothing to restore the real one. */
export function _setNow(fn) { clock = fn || (() => Date.now()); }

/** Where progress lives: a file in the Android app, localStorage everywhere else. */
const appFile = android && {
  getItem: () => android.load() || null,
  setItem: (_, text) => { if (!android.store(text)) throw new Error('not saved'); },
  keepDamaged: () => android.keepDamaged(),
  getDamaged: () => android.loadDamaged() || null,
  dropDamaged: () => android.dropDamaged(),
};
function storage() {
  if (appFile) return appFile;
  try { return typeof localStorage !== 'undefined' ? localStorage : null; } catch { return null; }
}

const DEFAULT_SETTINGS = { theme: 'auto', sound: true, audioSpeed: 1, dailyTarget: 20, reminder: false, reminderHour: 19, speaking: true };

function freshState() {
  return {
    v: 1,
    xp: 0,
    lessons: {},      // lessonId -> { stars, best (0..1), times, first, last }
    checkpoints: {},  // unitId -> { passed, best (0..1), tries, testedOut, ts }
    stories: {},      // unitId -> timestamp
    days: {},         // 'YYYY-MM-DD' -> xp earned that day
    streak: { current: 0, best: 0, last: null },
    srs: {},          // id -> { kind, box, due, unitId, lessonId, sq?, ref }
    achievements: {}, // id -> timestamp
    counts: { reviews: 0, perfect: 0 },
    plan: null,       // { day, lessons, reviews, reviewFirst } — what was done today
    flags: {},
    settings: { ...DEFAULT_SETTINGS },
  };
}

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const count = (v) => (Number.isFinite(v) && v > 0 ? Math.floor(v) : 0);

/** A valid value for a setting, or undefined when it cannot be used. */
function cleanSetting(key, value) {
  if (key === 'theme') return ['light', 'dark', 'auto'].includes(value) ? value : undefined;
  if (key === 'sound' || key === 'reminder' || key === 'speaking') return !!value;
  if (key === 'reminderHour') return Math.min(22, Math.max(7, Math.round(Number(value) || DEFAULT_SETTINGS.reminderHour)));
  if (key === 'audioSpeed') return Math.min(1.5, Math.max(0.5, Number(value) || 1));
  if (key === 'dailyTarget') return Math.min(500, Math.max(5, Math.round(Number(value) || DEFAULT_SETTINGS.dailyTarget)));
  return undefined;
}

/** Keep only the entries of a map that pass the test (and never a prototype key). */
function filterMap(map, ok) {
  const out = {};
  if (!isObj(map)) return out;
  for (const [k, v] of Object.entries(map)) if (ok(v)) out[k] = v;
  return out;
}

// Saved or imported state is never trusted: one broken entry must not stop the app from starting.
function hydrate(raw) {
  const base = freshState();
  if (!isObj(raw)) return base;
  const out = { ...base, ...raw };
  out.lessons = filterMap(raw.lessons, isObj);
  out.checkpoints = filterMap(raw.checkpoints, isObj);
  out.stories = filterMap(raw.stories, (v) => !!v);
  out.days = filterMap(raw.days, Number.isFinite);
  out.achievements = filterMap(raw.achievements, (v) => !!v);
  out.flags = filterMap(raw.flags, () => true);
  out.srs = filterMap(raw.srs, (e) => isObj(e) && (e.kind === 'word' || e.kind === 'exercise') && isObj(e.ref));
  for (const e of Object.values(out.srs)) {
    e.box = Math.min(5, Math.max(1, Math.round(Number(e.box)) || 1));
    e.due = Number.isFinite(e.due) ? e.due : 0;
  }
  out.xp = Number.isFinite(out.xp) ? Math.max(0, Math.floor(out.xp)) : 0;
  const streak = isObj(raw.streak) ? raw.streak : {};
  out.streak = { current: count(streak.current), best: count(streak.best), last: typeof streak.last === 'string' ? streak.last : null };
  out.plan = isObj(raw.plan) && typeof raw.plan.day === 'string'
    ? { day: raw.plan.day, lessons: count(raw.plan.lessons), reviews: count(raw.plan.reviews), reviewFirst: !!raw.plan.reviewFirst } : null;
  const counts = isObj(raw.counts) ? raw.counts : {};
  out.counts = { reviews: count(counts.reviews), perfect: count(counts.perfect) };
  out.settings = { ...DEFAULT_SETTINGS };
  for (const key of Object.keys(DEFAULT_SETTINGS)) {
    const value = isObj(raw.settings) && key in raw.settings ? cleanSetting(key, raw.settings[key]) : undefined;
    if (value !== undefined) out.settings[key] = value;
  }
  out.v = 1;
  return out;
}

const DAMAGED = `${KEY}.damaged`;
let lastText = null;    // what the storage held when this page last read or wrote it
let unreadable = false; // the saved progress could not be read at this start

/** Put an unreadable save aside: the next save() writes a fresh state over the original. */
function keepDamaged(ls, text) {
  unreadable = true;
  try {
    if (ls.keepDamaged) ls.keepDamaged();
    else if (text.length >= (ls.getItem(DAMAGED) || '').length) ls.setItem(DAMAGED, text);
  } catch { /* storage full: nothing more to do */ }
}

function load() {
  const ls = storage();
  if (!ls) return freshState();
  let text = null;
  try { text = ls.getItem(KEY); } catch { return freshState(); }
  if (!text) return freshState();
  let raw = null;
  try { raw = JSON.parse(text); } catch { /* handled below */ }
  if (!isObj(raw)) { keepDamaged(ls, text); return freshState(); }
  lastText = text;
  return hydrate(raw);
}

let state = load();
let course = { units: [] };
const listeners = new Set();

function emit() {
  for (const fn of [...listeners]) { try { fn(state); } catch (e) { console.error(e); } }
}

// ---------- basics ----------
export function getState() { return state; }

export function save() {
  const ls = storage();
  if (!ls) return false;
  try {
    const text = JSON.stringify(state);
    ls.setItem(KEY, text);
    lastText = text;
    return true;
  } catch { return false; }
}

/**
 * Take over what another open copy (a browser tab next to the installed app) has saved.
 * Call it when this page comes to the front: otherwise its old state would overwrite the new one.
 * -> true when something had changed
 */
export function refresh() {
  const ls = storage();
  if (!ls || ls === appFile) return false; // the Android app has one copy only
  let text = null;
  let raw = null;
  try { text = ls.getItem(KEY); if (!text || text === lastText) return false; raw = JSON.parse(text); } catch { return false; }
  if (!isObj(raw)) return false;
  state = hydrate(raw);
  lastText = text;
  mergeCards();
  emit();
  return true;
}

/** Was the saved progress unreadable at this start? */
export function loadFailed() { return unreadable; }
/** The text of a save that could not be read, or null. */
export function damagedCopy() {
  const ls = storage();
  try { return ls ? (ls.getDamaged ? ls.getDamaged() : ls.getItem(DAMAGED)) || null : null; } catch { return null; }
}
export function dropDamaged() {
  const ls = storage();
  try { if (ls) { if (ls.dropDamaged) ls.dropDamaged(); else ls.removeItem(DAMAGED); } } catch { /* nothing to drop */ }
}

/** Subscribe to any change. Returns an unsubscribe function. */
export function onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); }

/** content.js hands the loaded course over so the store can resolve words and lessons. */
export function attachContent(c) {
  course = c && Array.isArray(c.units) ? c : { units: [] };
  indexWords();
  if (mergeCards()) save();
}

// ---------- one card per word ----------
// The course repeats words across lessons (qytet is taught four times). Every copy points to
// the first lesson that teaches the word, so it is one card, one entry in the word list and
// one count. Same spelling with an unrelated meaning (verë: wine / summer) stays separate.
const GLOSS_FILLER = new Set(['to', 'i', 'a', 'an', 'the', 'of', 'or', 'and']);
const glossWords = (en) => normalize(en).split(' ').filter((w) => w && !GLOSS_FILLER.has(w));
let firstTaught = new Map(); // 'lessonId:sq' -> { unitId, lessonId, word } of the first lesson teaching it

function indexWords() {
  firstTaught = new Map();
  const senses = new Map(); // normalised sq -> [{ home, gloss:Set }]
  for (const u of course.units) {
    if (!u || u.missing) continue;
    for (const l of u.lessons || []) {
      for (const w of l.vocab || []) {
        if (!w || !w.sq) continue;
        const key = normalize(w.sq);
        const gloss = glossWords(w.en);
        const list = senses.get(key) || senses.set(key, []).get(key);
        let sense = list.find((s) => gloss.some((g) => s.gloss.has(g)));
        if (sense) for (const g of gloss) sense.gloss.add(g);
        else list.push(sense = { home: { unitId: u.id, lessonId: l.id, word: w }, gloss: new Set(gloss) });
        firstTaught.set(`${l.id}:${w.sq}`, sense.home);
      }
    }
  }
}

const homeOf = (lessonId, sq) => firstTaught.get(`${lessonId}:${sq}`) || null;

/** The SRS id of a vocab item as taught in a lesson (the same id for every lesson that repeats it). */
export function wordId(lessonId, sq) {
  const home = homeOf(lessonId, sq);
  return home ? `w:${home.lessonId}:${home.word.sq}` : `w:${lessonId}:${sq}`;
}

/** Fold cards saved per lesson by older versions into one card per word. -> true when something changed */
function mergeWordCards() {
  let changed = false;
  for (const [id, e] of Object.entries(state.srs)) {
    if (e.kind !== 'word') continue;
    const home = homeOf(e.lessonId, e.sq);
    const to = home && `w:${home.lessonId}:${home.word.sq}`;
    if (!to || to === id) continue;
    const kept = state.srs[to];
    // keep the copy the learner knows best
    if (!kept || (e.box || 1) > (kept.box || 1)) {
      state.srs[to] = { ...e, unitId: home.unitId, lessonId: home.lessonId, sq: home.word.sq, ref: home.word };
    }
    delete state.srs[id];
    changed = true;
  }
  return changed;
}

// What an exercise asks, without its answers: the same question after a correction in the course.
const askOf = (ex) => JSON.stringify([ex.type, ex.direction, ex.prompt, ex.sentence, ex.statement, ex.sq, (ex.pairs || []).map((p) => p && p.sq)]);
const mistakeId = (lessonId, ex) => `x:${lessonId}:${hashString(JSON.stringify(ex)).toString(36)}`;

/**
 * A mistake is saved as a copy of its exercise. Bring the copies up to date with the course, so a
 * corrected answer also reaches Review; a question that is gone from its lesson goes here too.
 * -> true when something changed
 */
function updateMistakeCards() {
  let changed = false;
  for (const [id, e] of Object.entries(state.srs)) {
    const now = e.kind === 'exercise' && findLesson(e.lessonId)?.exercises;
    if (!now || !now.length) continue;
    const text = JSON.stringify(e.ref);
    if (now.some((x) => JSON.stringify(x) === text)) continue;
    const live = now.find((x) => x && askOf(x) === askOf(e.ref));
    delete state.srs[id];
    changed = true;
    if (!live) continue;
    const to = mistakeId(e.lessonId, live);
    const kept = state.srs[to];
    if (!kept || e.box < kept.box) state.srs[to] = { ...e, ref: live }; // the copy that needs more practice
  }
  return changed;
}

function mergeCards() {
  const words = mergeWordCards();
  return updateMistakeCards() || words;
}

export function dayKey(ts = clock()) {
  const d = new Date(ts);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
/** The same time of day, n days from now. */
function inDays(n) {
  const d = new Date(clock());
  d.setDate(d.getDate() + n);
  return d.getTime();
}
const yesterdayKey = () => dayKey(inDays(-1));
/** Midnight at the start of a moment's day. */
export function startOfDay(ts = clock()) { return new Date(ts).setHours(0, 0, 0, 0); }

/** Practised today? "Tomorrow" counts too: after a flight west the date can go back a day. */
function practisedToday() {
  const { last } = state.streak;
  return !!last && (last === dayKey() || last === dayKey(inDays(1)));
}

const unitNum = (unitId) => parseInt(String(unitId).slice(1), 10) || 0;
/** 'u03l2' -> { unitId:'u03', n:2 } */
export function parseLessonId(lessonId) {
  const m = /^(u\d+)l(\d+)$/.exec(String(lessonId));
  return m ? { unitId: m[1], n: Number(m[2]) } : { unitId: '', n: 0 };
}
function findUnit(unitId) { return course.units.find((u) => u && u.id === unitId && !u.missing) || null; }
function findLesson(lessonId) {
  const u = findUnit(parseLessonId(lessonId).unitId);
  return (u && u.lessons && u.lessons.find((l) => l.id === lessonId)) || null;
}

// ---------- progress ----------
export function isLessonDone(lessonId) { return !!state.lessons[lessonId]; }
export function lessonStars(lessonId) { return state.lessons[lessonId]?.stars || 0; }
export function isUnitPassed(unitId) { return !!state.checkpoints[unitId]?.passed; }

/** A unit counts as cleared when its own or any later checkpoint is passed (testing out skips ahead). */
function isUnitCleared(unitId) {
  const n = unitNum(unitId);
  return Object.keys(state.checkpoints).some((id) => state.checkpoints[id]?.passed && unitNum(id) >= n);
}

export function isUnitUnlocked(unitId) {
  const n = unitNum(unitId);
  if (n <= 1) return true;
  return Object.keys(state.checkpoints).some((id) => state.checkpoints[id]?.passed && unitNum(id) >= n - 1);
}

export function isLessonUnlocked(lessonId) {
  const { unitId, n } = parseLessonId(lessonId);
  if (!unitId || !isUnitUnlocked(unitId)) return false;
  if (n <= 1 || isLessonDone(lessonId) || isUnitCleared(unitId)) return true;
  return isLessonDone(`${unitId}l${n - 1}`);
}

export function isStoryUnlocked(unitId) {
  return isUnitUnlocked(unitId) && (isLessonDone(`${unitId}l2`) || isUnitCleared(unitId));
}
export function isStoryDone(unitId) { return !!state.stories[unitId]; }

/**
 * What the big Continue button should start.
 * -> {type:'lesson', unitId, lessonId} | {type:'checkpoint', unitId} | {type:'soon', unitId} | {type:'done'}
 */
export function nextStep() {
  for (const u of course.units) {
    if (!u) continue;
    if (isUnitCleared(u.id)) continue;
    if (u.missing) return { type: 'soon', unitId: u.id };
    if (!isUnitUnlocked(u.id)) return { type: 'checkpoint', unitId: u.id, locked: true };
    const next = (u.lessons || []).find((l) => !isLessonDone(l.id));
    if (next) return { type: 'lesson', unitId: u.id, lessonId: next.id };
    return { type: 'checkpoint', unitId: u.id };
  }
  return { type: 'done' };
}

// ---------- today's plan ----------
export const REVIEW_STEP = 8; // review answers that tick the review step

/** Call BEFORE changing progress: the order of the day is fixed by what was due when it began. */
function countToday(kind) {
  const day = dayKey();
  if (!state.plan || state.plan.day !== day) state.plan = { day, lessons: 0, reviews: 0, reviewFirst: srsDue().length > 0 };
  state.plan[kind] += 1;
}

/**
 * The one or two things to do today, in order. No review step on a day without cards.
 * -> [{ kind:'review', done, due } | { kind:'next', done, step }]   (step = nextStep())
 */
export function todayPlan() {
  const p = state.plan && state.plan.day === dayKey() ? state.plan : { lessons: 0, reviews: 0, reviewFirst: null };
  const due = srsDue().length;
  const step = nextStep();
  const hasNext = step.type === 'lesson' || step.type === 'checkpoint';
  const next = hasNext || p.lessons > 0 ? { kind: 'next', done: p.lessons > 0, step } : null;
  const review = due > 0 || p.reviews > 0 ? { kind: 'review', due, done: due === 0 || p.reviews >= REVIEW_STEP } : null;
  return ((p.reviewFirst ?? due > 0) ? [review, next] : [next, review]).filter(Boolean);
}

// ---------- XP, streak, daily goal ----------
export function addXp(n, reason = '') {
  const amount = Math.max(0, Math.round(Number(n) || 0));
  if (reason === 'practice') countToday('reviews');
  if (amount > 0) {
    const today = dayKey();
    state.xp += amount;
    state.days[today] = (state.days[today] || 0) + amount;
    const s = state.streak;
    if (!practisedToday()) {
      s.current = s.last === yesterdayKey() ? (s.current || 0) + 1 : 1;
      s.last = today;
      s.best = Math.max(s.best || 0, s.current);
    }
    state.lastReason = reason;
  }
  const newAchievements = collectAchievements();
  save();
  emit();
  return newAchievements;
}

export function streak() {
  const s = state.streak;
  const doneToday = practisedToday();
  const alive = doneToday || s.last === yesterdayKey();
  return { current: alive ? s.current || 0 : 0, best: s.best || 0, doneToday };
}

export function dailyGoal() {
  return { target: Number(state.settings.dailyTarget) || DEFAULT_SETTINGS.dailyTarget, today: state.days[dayKey()] || 0 };
}

// ---------- completing things ----------
function srsAdd(id, entry) {
  if (state.srs[id]) return false;
  state.srs[id] = { box: 1, due: inDays(SRS_INTERVALS[0]), ...entry };
  return true;
}

/**
 * correct = answers right at the first try, total = number of exercises,
 * mistakes = exercises answered wrong (exercise objects, or {exercise, given}).
 */
export function completeLesson(lessonId, { correct = 0, total = 0, mistakes = [] } = {}) {
  const { unitId } = parseLessonId(lessonId);
  countToday('lessons');
  const good = Math.max(0, Math.min(Number(correct) || 0, Number(total) || 0));
  const stars = starsFor(good, total);
  const accuracy = total > 0 ? good / total : 0;
  const prev = state.lessons[lessonId];
  const firstTime = !prev;
  const ts = clock();
  state.lessons[lessonId] = {
    stars: Math.max(prev?.stars || 0, stars),
    best: Math.max(prev?.best || 0, accuracy),
    times: (prev?.times || 0) + 1,
    first: prev?.first || ts,
    last: ts,
  };
  if (total > 0 && good === total) state.counts.perfect = (state.counts.perfect || 0) + 1;

  const lesson = findLesson(lessonId);
  for (const w of lesson?.vocab || []) {
    if (!w || !w.sq) continue;
    const home = homeOf(lessonId, w.sq) || { unitId, lessonId, word: w };
    srsAdd(wordId(lessonId, w.sq), { kind: 'word', unitId: home.unitId, lessonId: home.lessonId, sq: home.word.sq, ref: home.word });
  }
  for (const m of mistakes || []) {
    const asked = m && m.exercise ? m.exercise : m;
    const ex = asked?.origin || asked; // a sentence that was asked in another way is kept as the course has it
    if (!ex || typeof ex !== 'object' || !ex.type || ex.type === 'speak') continue;
    if (ex.type === 'match') continue; // its words are cards of their own
    const id = mistakeId(lessonId, ex);
    if (!srsAdd(id, { kind: 'exercise', unitId, lessonId, ref: ex })) {
      state.srs[id].box = 1;
      state.srs[id].due = inDays(SRS_INTERVALS[0]);
    }
  }

  const xp = 10 + good;
  const newAchievements = addXp(xp, 'lesson');
  return { xp, stars, newAchievements, firstTime, accuracy };
}

/** Pass at >= 80 %. -> {passed, xp, score, testedOut, firstPass, newAchievements} */
export function completeCheckpoint(unitId, { correct = 0, total = 0 } = {}) {
  const score = total > 0 ? Math.min(1, correct / total) : 0;
  const passed = score >= PASS_MARK;
  if (passed) countToday('lessons'); // a failed try gives no XP, so the day is not done yet
  const prev = state.checkpoints[unitId] || {};
  const firstPass = passed && !prev.passed;
  const lessonsDone = (findUnit(unitId)?.lessons || []).every((l) => isLessonDone(l.id));
  const testedOut = firstPass ? !lessonsDone : !!prev.testedOut;
  state.checkpoints[unitId] = {
    passed: !!prev.passed || passed,
    best: Math.max(prev.best || 0, score),
    tries: (prev.tries || 0) + 1,
    testedOut,
    ts: passed ? clock() : prev.ts || null,
  };
  const xp = passed ? 20 : 0;
  const newAchievements = addXp(xp, 'checkpoint');
  return { passed, xp, score, testedOut, firstPass, newAchievements };
}

export function completeStory(unitId) {
  const first = !state.stories[unitId];
  state.stories[unitId] = state.stories[unitId] || clock();
  const xp = first ? 8 : 2;
  const newAchievements = addXp(xp, 'story');
  return { xp, first, newAchievements };
}

// ---------- spaced repetition ----------
function srsView(id) {
  const e = state.srs[id];
  if (!e) return null;
  let ref = e.ref;
  if (e.kind === 'word') {
    const live = findLesson(e.lessonId)?.vocab?.find((w) => w.sq === e.sq);
    if (live) ref = live;
  }
  return { id, kind: e.kind, ref, due: e.due, box: e.box, unitId: e.unitId, lessonId: e.lessonId };
}

export function srsItems() { return Object.keys(state.srs).map(srsView).filter(Boolean); }

/** Cards come due by day, not by the minute: practising a little earlier than yesterday is fine. */
export function srsDue() {
  const tomorrow = startOfDay(inDays(1));
  return srsItems().filter((i) => i.due < tomorrow).sort((a, b) => a.due - b.due || a.box - b.box);
}

/** Right → one box up (max 5); wrong → back to box 1. Adds 1 XP per review answer. */
export function srsAnswer(id, correct) {
  const e = state.srs[id];
  if (!e) return null;
  countToday('reviews');
  e.box = correct ? Math.min(5, (e.box || 1) + 1) : 1;
  e.due = inDays(SRS_INTERVALS[e.box - 1]);
  state.counts.reviews = (state.counts.reviews || 0) + 1;
  addXp(1, 'review');
  return { id, box: e.box, due: e.due };
}

/**
 * Vocabulary of every completed lesson, each item with unitId, lessonId and srsId.
 * A word repeated in later lessons is listed once, at the first completed lesson that has it.
 */
export function knownWords() {
  const out = [];
  const seen = new Set();
  for (const u of course.units) {
    if (!u || u.missing) continue;
    for (const l of u.lessons || []) {
      if (!isLessonDone(l.id)) continue;
      for (const w of l.vocab || []) {
        if (!w || !w.sq) continue;
        const srsId = wordId(l.id, w.sq);
        if (seen.has(srsId)) continue;
        seen.add(srsId);
        out.push({ ...w, unitId: u.id, lessonId: l.id, srsId });
      }
    }
  }
  return out;
}

// ---------- achievements ----------
const passedCount = () => Object.values(state.checkpoints).filter((c) => c && c.passed).length;
const wordCount = () => Object.values(state.srs).filter((e) => e && e.kind === 'word').length;
const lessonCount = () => Object.keys(state.lessons).length;

const ACHIEVEMENTS = [
  { id: 'first-lesson', emoji: '🐣', title: 'Hapi i parë', desc: 'Finish your first lesson.', test: () => lessonCount() >= 1 },
  { id: 'lessons-10', emoji: '🎒', title: 'On the road', desc: 'Finish 10 lessons.', test: () => lessonCount() >= 10 },
  { id: 'lessons-25', emoji: '🚐', title: 'Seasoned traveller', desc: 'Finish 25 lessons.', test: () => lessonCount() >= 25 },
  { id: 'perfect', emoji: '💎', title: 'Pa gabime', desc: 'Finish a lesson without a single mistake.', test: () => (state.counts.perfect || 0) >= 1 },
  { id: 'streak-3', emoji: '🔥', title: 'Three in a row', desc: 'Learn 3 days in a row.', test: () => (state.streak.best || 0) >= 3 },
  { id: 'streak-7', emoji: '🗓️', title: 'A full week', desc: 'Learn 7 days in a row.', test: () => (state.streak.best || 0) >= 7 },
  { id: 'streak-30', emoji: '🏔️', title: 'Mountain steady', desc: 'Learn 30 days in a row.', test: () => (state.streak.best || 0) >= 30 },
  { id: 'xp-100', emoji: '⭐', title: '100 XP', desc: 'Earn 100 XP.', test: () => state.xp >= 100 },
  { id: 'xp-500', emoji: '🌟', title: '500 XP', desc: 'Earn 500 XP.', test: () => state.xp >= 500 },
  { id: 'xp-2000', emoji: '☄️', title: '2000 XP', desc: 'Earn 2000 XP.', test: () => state.xp >= 2000 },
  { id: 'words-50', emoji: '📚', title: '50 fjalë', desc: 'Learn 50 words.', test: () => wordCount() >= 50 },
  { id: 'words-200', emoji: '📖', title: 'Walking dictionary', desc: 'Learn 200 words.', test: () => wordCount() >= 200 },
  { id: 'checkpoint-1', emoji: '📮', title: 'First postcard', desc: 'Pass your first checkpoint.', test: () => passedCount() >= 1 },
  { id: 'checkpoint-6', emoji: '🧭', title: 'Halfway there', desc: 'Collect 6 postcards.', test: () => passedCount() >= 6 },
  { id: 'checkpoint-12', emoji: '🦅', title: 'Shqiponjë', desc: 'Collect all 12 postcards.', test: () => passedCount() >= 12 },
  { id: 'test-out', emoji: '⏩', title: 'Shortcut', desc: 'Test out of a unit.', test: () => Object.values(state.checkpoints).some((c) => c && c.passed && c.testedOut) },
  { id: 'story-1', emoji: '💬', title: 'Storyteller', desc: 'Finish your first story.', test: () => Object.keys(state.stories).length >= 1 },
  { id: 'reviews-50', emoji: '🐘', title: 'Elephant memory', desc: 'Answer 50 review cards.', test: () => (state.counts.reviews || 0) >= 50 },
];

function collectAchievements() {
  const fresh = [];
  for (const a of ACHIEVEMENTS) {
    if (state.achievements[a.id]) continue;
    let ok = false;
    try { ok = a.test(); } catch { ok = false; }
    if (ok) {
      state.achievements[a.id] = clock();
      fresh.push({ id: a.id, title: a.title, desc: a.desc, emoji: a.emoji, earned: true });
    }
  }
  return fresh;
}

export function achievements() {
  return ACHIEVEMENTS.map((a) => ({
    id: a.id, title: a.title, desc: a.desc, emoji: a.emoji,
    earned: !!state.achievements[a.id], earnedAt: state.achievements[a.id] || null,
  }));
}

// ---------- settings, flags ----------
export function settings() { return { ...state.settings }; }

export function setSetting(key, value) {
  if (!Object.hasOwn(DEFAULT_SETTINGS, key)) return false;
  const clean = cleanSetting(key, value);
  if (clean === undefined) return false;
  state.settings[key] = clean;
  save();
  emit();
  return true;
}

/** Small persistent flags for one-time hints (not part of the spec'd API, used by core). */
export function getFlag(key) { return state.flags[key]; }
export function setFlag(key, value = true) { state.flags[key] = value; save(); }

// ---------- backup ----------
export function exportData() {
  return JSON.stringify({ app: 'shqipe', v: 1, exported: new Date(clock()).toISOString(), state });
}

// Facts about a device, not about the learner: a backup from another phone must not bring them along.
const DEVICE_FLAGS = ['noAlbanianSpeech', 'audioSaved', 'pushCode', 'pushTodo', 'reminderSeen', 'speechNote', 'voiceNotice', 'version'];

/** Replaces all progress. Throws an Error with a readable message when the text is not a backup. */
export function importData(text) {
  let data;
  try { data = JSON.parse(String(text)); } catch { throw new Error('This is not a valid Shqipe backup.'); }
  const raw = data && data.app === 'shqipe' && data.state ? data.state : data;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw) || typeof raw.xp !== 'number' || typeof raw.lessons !== 'object') {
    throw new Error('This is not a valid Shqipe backup.');
  }
  const here = state;
  state = hydrate(raw);
  for (const f of DEVICE_FLAGS) { if (f in here.flags) state.flags[f] = here.flags[f]; else delete state.flags[f]; }
  state.settings.reminder = here.settings.reminder; // needs this device's permission
  mergeCards();
  save();
  emit();
  return true;
}

export function resetAll() {
  state = freshState();
  dropDamaged();
  save();
  emit();
}
