// Answer checking. Pure functions only — no DOM, safe to import under node.

const SINGLE_QUOTES = /[‘’‚‛′`´]/g;
const DOUBLE_QUOTES = /[“”„‟«»"]/g;

// The apostrophe is optional wherever leaving it out cannot make another common word
// ("Im", "dont", "hes", "theyre" — phone typists skip it). "were", "well", "ill", "shell",
// "hell", "wed" are real words, so we're and the 'll forms still need their apostrophe.
// Both sides of a comparison go through the same list, so a rare clash ("its") stays consistent.
const CONTRACTIONS = [
  [/\bi'?m\b/g, 'i am'], [/\b(you|they)'?re\b/g, '$1 are'], [/\bwe're\b/g, 'we are'],
  [/\b(he|she|it|that|what|where|who|there|here|how)'?s\b/g, '$1 is'],
  [/\bcan'?t\b/g, 'cannot'], [/\bcan not\b/g, 'cannot'], [/\bwon'?t\b/g, 'will not'],
  [/\b(do|does|did|is|are|was|were|have|has|had|would|should|could)n'?t\b/g, '$1 not'],
  [/\b(i|you|we|they)'?ve\b/g, '$1 have'], [/\b(i|you|he|she|we|they|it)'ll\b/g, '$1 will'],
  [/\blet'?s\b/g, 'let us'],
];

/**
 * Lower-case, straighten quotes, drop punctuation and extra spaces.
 * splitApostrophes: keep s'lexoj as two words ("s lexoj") instead of gluing it to "slexoj".
 */
export function normalize(text, { lang, splitApostrophes = false } = {}) {
  let s = String(text ?? '').normalize('NFC').toLowerCase().replace(SINGLE_QUOTES, "'");
  if (lang === 'en') for (const [re, to] of CONTRACTIONS) s = s.replace(re, to);
  return s
    .replace(DOUBLE_QUOTES, ' ')
    .replace(/[.,!?;:()[\]{}¿¡…]/g, ' ')
    .replace(/[–—\-_/]/g, ' ')
    .replace(/'/g, splitApostrophes ? ' ' : '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** ë → e, ç → c (and any other combining accent). */
export function stripDiacritics(text) {
  return String(text ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').normalize('NFC');
}

/** True when a and b differ by exactly one insert / delete / substitute / neighbour swap. */
export function isOneTypo(a, b) {
  if (a === b) return false;
  const la = a.length, lb = b.length;
  if (Math.abs(la - lb) > 1) return false;
  let i = 0;
  while (i < la && i < lb && a[i] === b[i]) i++;
  if (la === lb) {
    if (a.slice(i + 1) === b.slice(i + 1)) return true; // substitution
    return a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2); // swap
  }
  const [long, short] = la > lb ? [a, b] : [b, a];
  return long.slice(i + 1) === short.slice(i);
}

// ---------- typo tolerance ----------
// Words that exist in the course. A "typo" that spells another real word (shkova / shikova,
// vjetër / tjetër) is a different word, not a slip of the finger.
let lexicon = new Set();
const typoForm = (text, lang) => stripDiacritics(normalize(text, { lang, splitApostrophes: true }));

// Keys whose strings are prose about the language, not the language itself.
const PROSE_KEYS = new Set(['explain', 'body', 'intro', 'tip', 'text', 'goal', 'note', 'statement', 'heading', 'title', 'subtitle',
  'pron', 'id', 'color', 'emoji', 'cefr', 'type', 'direction', 'gender', 'place', 'speaker']);

/** Every word used in the course's Albanian and English material, in the form typo checks compare. */
export function buildLexicon(units) {
  const words = new Set();
  (function walk(value, key) {
    if (typeof value === 'string') {
      if (!PROSE_KEYS.has(key)) for (const w of typoForm(value).split(' ')) if (w) words.add(w);
    } else if (Array.isArray(value)) {
      for (const v of value) walk(v, key);
    } else if (value && typeof value === 'object') {
      for (const [k, v] of Object.entries(value)) walk(v, k);
    }
  })(units, '');
  return words;
}

/** content.js hands over the course vocabulary (see buildLexicon). Pass nothing to clear it. */
/** More real words (verb forms) a typo must not turn into. */
export function addToLexicon(texts) { for (const t of texts) for (const w of typoForm(t).split(' ')) if (w) lexicon.add(w); }
export function setLexicon(words) { lexicon = words instanceof Set ? words : new Set(words || []); }

// A typo is forgiven only inside a word longer than 5 letters, never at the first letter and
// never in the last two: Albanian grammar lives in the endings (student / studente,
// shtëpi / shtëpia). It is never forgiven when what was typed is itself a word of the course.
function wordTypoOk(given, answer) {
  if (answer.length <= 5) return false;
  if (given[0] !== answer[0]) return false;
  if (given.slice(-2) !== answer.slice(-2)) return false;
  if (lexicon.has(given)) return false;
  return isOneTypo(given, answer);
}

function typoMatch(given, answer) {
  const gw = given.split(' '), aw = answer.split(' ');
  if (gw.length !== aw.length) return false;
  let diffs = 0;
  for (let i = 0; i < aw.length; i++) {
    if (gw[i] === aw[i]) continue;
    if (++diffs > 1 || !wordTypoOk(gw[i], aw[i])) return false;
  }
  return diffs === 1;
}

function variants(answers) {
  const out = [];
  for (const a of [].concat(answers || [])) {
    if (typeof a !== 'string' || !a.trim()) continue;
    out.push(a);
    const noParen = a.replace(/\s*\([^)]*\)/g, '').trim();
    if (noParen && noParen !== a) out.push(noParen);
  }
  return out;
}

/**
 * Compare a typed answer with the list of accepted answers.
 * -> { correct, almost?, given, answer }   (answer = the accepted form to show)
 */
export function checkText(given, answers, { lang } = {}) {
  const list = variants(answers);
  const shown = list[0] ?? '';
  const g = normalize(given, { lang });
  const res = { correct: false, given: String(given ?? '').trim(), answer: shown };
  if (!g || !list.length) return res;
  const norm = list.map((a) => normalize(a, { lang }));

  let i = norm.indexOf(g);
  if (i >= 0) return { ...res, correct: true, answer: list[i] };

  const gs = stripDiacritics(g);
  i = norm.findIndex((a) => stripDiacritics(a) === gs);
  if (i >= 0) return { ...res, correct: true, answer: list[i], almost: `Watch the letters: ${list[i]}` };

  // Apostrophes separate words here, so "lexoj" can never pass as a typo of "s'lexoj".
  const gt = typoForm(given, lang);
  i = list.findIndex((a) => typoMatch(gt, typoForm(a, lang)));
  if (i >= 0) return { ...res, correct: true, answer: list[i], almost: `Almost — small typo. Correct form: ${list[i]}` };

  return res;
}

/** The canonical correct answer of an exercise, as text. */
export function answerText(ex) {
  switch (ex?.type) {
    case 'mcq': return String(ex.options?.[ex.answer] ?? '');
    case 'fill': return String(ex.sentence ?? '').replace('___', ex.options?.[ex.answer] ?? '___');
    case 'bank': return String(ex.answer ?? '');
    case 'type': return String(ex.answers?.[0] ?? '');
    case 'listen':
    case 'speak': return String(ex.sq ?? '');
    case 'truefalse': return ex.answer ? 'True' : 'False';
    case 'match': return (ex.pairs || []).map((p) => `${p.sq} = ${p.en}`).join(' · ');
    default: return '';
  }
}

/** A one-line description of what an exercise asked (for mistake lists). */
export function promptText(ex) {
  switch (ex?.type) {
    case 'mcq': return ex.sq ? `${ex.prompt} — ${ex.sq}` : String(ex.prompt ?? '');
    case 'fill': return String(ex.sentence ?? '');
    case 'bank':
    case 'type': return String(ex.prompt ?? '');
    case 'listen': return `Listening: ${ex.en ?? ''}`.trim();
    case 'truefalse': return String(ex.statement ?? '');
    case 'match': return 'Match the pairs';
    default: return '';
  }
}

/** The Albanian side of an exercise (for the speaker button), or ''. */
export function albanianText(ex) {
  switch (ex?.type) {
    case 'mcq': return ex.sq || '';
    case 'fill': return answerText(ex);
    case 'bank': return ex.direction === 'sq2en' ? ex.prompt : ex.answer;
    case 'type': return ex.direction === 'sq2en' ? ex.prompt : (ex.answers?.[0] ?? '');
    case 'listen':
    case 'speak': return ex.sq || '';
    default: return '';
  }
}

/**
 * Check any exercise.
 *   mcq / fill : given = chosen option index
 *   truefalse  : given = boolean
 *   bank       : given = array of tokens (or a string)
 *   type/listen: given = typed string
 *   match      : given = { wrong: number of wrong attempts }
 * -> { correct, almost?, given (text), answer (text) }
 */
export function checkExercise(ex, given) {
  const answer = answerText(ex);
  switch (ex?.type) {
    case 'mcq':
    case 'fill': {
      const idx = Number(given);
      return { correct: Number.isInteger(idx) && idx === ex.answer, given: String(ex.options?.[idx] ?? ''), answer };
    }
    case 'truefalse': {
      const g = given === true || given === 'true';
      return { correct: g === !!ex.answer, given: g ? 'True' : 'False', answer };
    }
    case 'bank': {
      const text = Array.isArray(given) ? given.join(' ') : String(given ?? '');
      const lang = ex.direction === 'en2sq' ? 'sq' : 'en';
      const got = normalize(text, { lang });
      // "alts" lists other word orders that are just as correct as "answer".
      const ok = !!text.trim() && [ex.answer, ...(Array.isArray(ex.alts) ? ex.alts : [])].some((a) => normalize(a, { lang }) === got);
      return { correct: ok, given: text, answer };
    }
    case 'type':
      return checkText(given, ex.answers, { lang: ex.direction === 'en2sq' ? 'sq' : 'en' });
    case 'listen':
      return checkText(given, [ex.sq], { lang: 'sq' });
    case 'speak': // judged while listening (speech-match.js)
      return { correct: !!given?.ok, given: String(given?.heard ?? ''), answer };
    case 'match': {
      const wrong = Number(given?.wrong ?? 0);
      return { correct: wrong <= 1, given: wrong ? `${wrong} wrong ${wrong === 1 ? 'try' : 'tries'}` : '', answer };
    }
    default:
      return { correct: false, given: '', answer };
  }
}

// ---------- listen exercises without an Albanian voice ----------
const SPARE_WORDS = ['not', 'they', 'very', 'here', 'today', 'good', 'we', 'have'];
const bare = (word) => normalize(word).replace(/\s/g, '');
const EDGE_PUNCT = /^[.,!?;:"“”]+|[.,!?;:"“”]+$/g;

/** English words that appear in a list of exercises: distractor material for listenFallback. */
export function englishPool(exercises) {
  const out = [];
  const seen = new Set();
  for (const ex of exercises || []) {
    if (!ex || typeof ex !== 'object') continue;
    const texts = ex.type === 'listen' || ex.type === 'fill' ? [ex.en]
      : ex.type === 'bank' ? [ex.direction === 'en2sq' ? ex.prompt : ex.answer]
      : ex.type === 'type' ? (ex.direction === 'en2sq' ? [ex.prompt] : [ex.answers?.[0]])
      : ex.type === 'match' ? (ex.pairs || []).map((p) => p && p.en)
      : [];
    for (const t of texts) {
      for (const w of String(t ?? '').replace(/\([^)]*\)/g, ' ').split(/\s+/)) {
        const b = bare(w);
        if (b.length < 2 || seen.has(b)) continue;
        seen.add(b);
        out.push(w.replace(EDGE_PUNCT, ''));
      }
    }
  }
  return out;
}

/**
 * listen → "build it in English" for devices without an Albanian voice.
 * A listen item carries a single English gloss, so free typing would mark every other good
 * translation wrong; a word bank made from that gloss has exactly one answer.
 * pool = English words for distractors (englishPool of the running session).
 */
export function listenFallback(ex, pool = []) {
  if (ex?.type !== 'listen') return ex;
  // "Good day / hello" → "Good day"; "Who is this? (a man)" → "Who is this"
  const first = String(ex.en ?? '').split(/\s+\/\s+|\s*;\s*/)[0].replace(/\s*\([^)]*\)/g, ' ');
  const words = first.split(/\s+/).map((w) => w.replace(EDGE_PUNCT, '')).filter(Boolean);
  if (!words.length) return { type: 'type', direction: 'sq2en', prompt: ex.sq, answers: [String(ex.en ?? '')], explain: ex.explain, fromListen: true };
  const used = new Set(words.map(bare));
  const candidates = [];
  for (const w of [...pool, ...SPARE_WORDS]) {
    const b = bare(w);
    if (!b || used.has(b)) continue;
    used.add(b);
    candidates.push(w);
  }
  const spare = seededShuffle(candidates, `${ex.sq}|spare`);
  return { type: 'bank', direction: 'sq2en', prompt: ex.sq, answer: words.join(' '), distractors: spare.slice(0, 3), explain: ex.explain, fromListen: true };
}

// ---------- deterministic shuffling ----------
export function hashString(str) {
  let h = 2166136261;
  const s = String(str);
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Fisher–Yates with a seed: same seed → same order. Returns a new array. */
export function seededShuffle(list, seed) {
  const out = list.slice();
  const rnd = mulberry32(typeof seed === 'number' ? seed : hashString(seed));
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/** Word-bank tokens [{id, text}] — answer words + distractors, shuffled, never in solved order. */
export function bankTokens(ex, salt = '') {
  const words = String(ex.answer ?? '').split(/\s+/).filter(Boolean);
  const all = words.concat(ex.distractors || []).map((text, id) => ({ id, text }));
  let out = seededShuffle(all, `${ex.prompt}|${ex.answer}|${salt}`);
  const solved = (arr) => words.length > 1 && words.every((w, i) => arr[i]?.text === w);
  if (solved(out)) out = out.slice(1).concat(out[0]);
  return out;
}

/** Stars for an accuracy between 0 and 1. */
export function starsFor(correct, total) {
  const acc = total > 0 ? correct / total : 0;
  return acc >= 0.9 ? 3 : acc >= 0.7 ? 2 : 1;
}

/** Key of a recorded audio clip for a piece of Albanian text (shared by the app and tools/audio-list.mjs). */
export function audioText(text) {
  return String(text ?? '').replace(/___/g, ' ').replace(/\s+/g, ' ').trim();
}
export function audioKey(text) {
  return hashString(audioText(text)).toString(36);
}

/** One word out of a sentence, as it is read out by itself: "Mirëdita!" -> "mirëdita", "S’ka," -> "s'ka". */
export function wordSound(word) {
  return String(word ?? '').normalize('NFC').toLowerCase().replace(SINGLE_QUOTES, "'")
    .replace(DOUBLE_QUOTES, ' ').replace(/[.,!?;:()[\]{}¿¡…–—_/]/g, ' ').replace(/\s+/g, ' ').trim();
}

// ---------- words with the same meaning ----------
const hasNote = (en) => /\([^)]*\)/.test(en);
/** "good day, hello (daytime)" -> { good day, hello } */
function meanings(en) {
  return new Set(String(en ?? '').replace(/\([^)]*\)/g, ' ').replace(/\b(s?he) \/ (s?he)\b/gi, '$1 or $2').split(/[,;/]/)
    .map((m) => normalize(m, { lang: 'en' })).filter(Boolean));
}
/** The note of one word points at the other: "to, at (same as te)" */
const sameAs = (a, b) => [[a, b], [b, a]].some(([x, y]) => {
  const m = /\(same as ([^)]+)\)/i.exec(x.en);
  return !!m && normalize(m[1]) === normalize(y.sq);
});

/** Could b also be meant by a's English? Two words that both carry a note, like "my (…masculine…)", are told apart by it. */
export function confusable(a, b) {
  if (sameAs(a, b)) return true;
  if (hasNote(a.en) && hasNote(b.en)) return normalize(a.en) === normalize(b.en);
  const other = meanings(b.en);
  return [...meanings(a.en)].some((m) => other.has(m));
}

/** Is b a right answer when a's English is asked? "hello" -> also "good day, hello (daytime)" */
export function alsoRight(a, b) {
  if (sameAs(a, b) || normalize(a.en) === normalize(b.en)) return true;
  if (hasNote(a.en)) return false; // the note asks for one particular word
  const other = meanings(b.en);
  return [...meanings(a.en)].every((m) => other.has(m));
}

// ---------- tap-a-word hints ----------
let glossary = new Map();
const glossKey = (w) => normalize(w, { lang: 'sq' }).replace(/\s+/g, ' ');

/** Albanian word -> English meaning, from every vocab list and match pair of the course. */
export function buildGlossary(units) {
  const map = new Map();
  const put = (sq, en) => {
    if (typeof sq !== 'string' || typeof en !== 'string') return;
    for (const form of sq.split(/[,/]/)) {
      const k = glossKey(form.replace(/\([^)]*\)/g, ''));
      if (k && !k.includes(' ') && !map.has(k)) map.set(k, en);
    }
  };
  for (const u of units || []) {
    for (const l of u.lessons || []) {
      for (const v of l.vocab || []) put(v.sq, v.en);
      for (const e of l.exercises || []) if (e.type === 'match') for (const p of e.pairs || []) put(p.sq, p.en);
    }
  }
  return map;
}
export function setGlossary(map) { glossary = map instanceof Map ? map : new Map(); }

// Exact word forms with a hand-written meaning (content/glossary.json): { "natën": "the night, as object (natë)" }
let forms = {};
export function setWordForms(obj) { forms = obj && typeof obj === 'object' ? obj : {}; }

// Endings a noun, adjective or verb may carry on top of its dictionary form.
const ENDINGS = ['ave', 'eve', 'jnë', 'jmë', 'ët', 'ën', 'in', 'un', 'it', 'ut', 'së', 'në', 'të', 'ja', 'et', 'ni', 've', 'a', 'i', 'u', 'e', 't', 's', 'n', 'j', 'ë'];

/** Meaning of one Albanian word as used in a sentence: { base, en, exact } or null. */
export function glossOf(word) {
  const k = glossKey(word);
  if (!k) return null;
  if (typeof forms[k] === 'string' && forms[k]) return { base: k, en: forms[k], exact: true };
  if (glossary.has(k)) return { base: k, en: glossary.get(k), exact: true };
  for (const end of ENDINGS) {
    if (k.length - end.length < 2 || !k.endsWith(end)) continue;
    const stem = k.slice(0, -end.length);
    for (const cand of [stem, stem + 'ë', stem + 'e', stem + 'j', stem + 'oj']) {
      if (glossary.has(cand)) return { base: cand, en: glossary.get(cand), exact: false };
    }
  }
  return null;
}
