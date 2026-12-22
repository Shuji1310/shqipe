// Compares what the phone heard with the sentence on screen. Pure: tested under node.
// Speech recognition writes down what it THINKS it heard, so matching is forgiving on purpose:
// a word counts when most of its letters agree, and tiny words weigh little.
import { normalize, stripDiacritics } from './check.js';

const ONES = ['zero', 'një', 'dy', 'tre', 'katër', 'pesë', 'gjashtë', 'shtatë', 'tetë', 'nëntë', 'dhjetë'];
const TENS = { 2: 'njëzet', 3: 'tridhjetë', 4: 'dyzet', 5: 'pesëdhjetë', 6: 'gjashtëdhjetë', 7: 'shtatëdhjetë', 8: 'tetëdhjetë', 9: 'nëntëdhjetë' };
/** Recognisers like to write digits: 25 -> "njëzet e pesë". */
export function numberWords(n) {
  if (n <= 10) return ONES[n];
  if (n < 20) return `${ONES[n - 10]}mbëdhjetë`;
  if (n === 100) return 'njëqind';
  if (n > 100) return String(n);
  return TENS[Math.floor(n / 10)] + (n % 10 ? ` e ${ONES[n % 10]}` : '');
}

const fold = (text) => stripDiacritics(normalize(String(text ?? '').replace(/\d+/g, (d) => ` ${numberWords(Number(d))} `), { splitApostrophes: true }));

function distance(a, b) {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length];
}
const similar = (a, b) => 1 - distance(a, b) / Math.max(a.length, b.length, 1);
const sameWord = (a, b) => a === b || (Math.max(a.length, b.length) > 2 && similar(a, b) > 0.6);
const weight = (w) => (w.length <= 2 ? 0.4 : 1);

/** One transcript against the target -> { ok, score, hits:[bool per target word] } */
function compare(target, heard) {
  const t = target.map(fold);
  const g = fold(heard).split(' ').filter(Boolean);
  // longest common subsequence with fuzzy words: order matters, extra words do not
  const best = Array.from({ length: t.length + 1 }, () => new Array(g.length + 1).fill(0));
  for (let i = t.length - 1; i >= 0; i--) {
    for (let j = g.length - 1; j >= 0; j--) {
      best[i][j] = Math.max(best[i + 1][j], best[i][j + 1], sameWord(t[i], g[j]) ? best[i + 1][j + 1] + weight(t[i]) : 0);
    }
  }
  const hits = t.map(() => false);
  for (let i = 0, j = 0; i < t.length && j < g.length;) {
    if (sameWord(t[i], g[j]) && Math.abs(best[i][j] - best[i + 1][j + 1] - weight(t[i])) < 1e-9) { hits[i] = true; i++; j++; } else if (best[i + 1][j] >= best[i][j + 1]) i++; else j++;
  }
  const total = t.reduce((n, w) => n + weight(w), 0) || 1;
  let score = best[0][0] / total;
  // words glued together or cut differently ("si je" -> "sije"): compare the letters alone
  const whole = similar(t.join(''), g.join(''));
  if (whole >= 0.8) { score = Math.max(score, whole); if (score >= PASS) hits.fill(true); }
  return { ok: score >= PASS, score, hits };
}
export const PASS = 0.72; // measured: 47 of 48 spoken course sentences pass, 1 in 1000 wrong ones

/** Words of a sentence as shown on screen. */
export const sentenceWords = (sq) => String(sq).split(/\s+/).filter((w) => /[\p{L}\d]/u.test(w));

/** Best of all transcripts -> { ok, score, hits, heard } */
export function judge(sq, transcripts) {
  const target = sentenceWords(sq);
  let top = { ok: false, score: 0, hits: target.map(() => false), heard: String(transcripts?.[0] ?? '') };
  for (const heard of transcripts || []) {
    const r = compare(target, heard);
    if (r.score > top.score) top = { ...r, heard };
  }
  return top;
}

/** Is this sentence good for speaking? One breath, no brackets or alternatives. */
export function speakable(sq) {
  const s = String(sq || '').trim();
  const n = sentenceWords(s).length;
  return n >= 3 && n <= 7 && !/[()/_—–:;“”"]/.test(s) && !/[.!?…].*\p{L}/u.test(s);
}
