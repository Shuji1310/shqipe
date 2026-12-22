// Verb forms, their English and the drill questions. Pure: tested under node.
export const PERSONS = [
  { sq: 'Unë', en: 'I', who: 0 }, { sq: 'Ti', en: 'you', hint: 'one person', who: 1 }, { sq: 'Ai', also: ['Ajo'], en: 'he', label: 'ai / ajo', who: 2 },
  { sq: 'Ne', en: 'we', who: 3 }, { sq: 'Ju', en: 'you', hint: 'several people', who: 4 }, { sq: 'Ata', also: ['Ato'], en: 'they', label: 'ata / ato', who: 5 },
];
export const TENSES = [
  { id: 'present', label: 'Now', example: 'I work' },
  { id: 'past', label: 'Past', example: 'I worked' },
  { id: 'future', label: 'Future', example: 'I will work' },
];

export function form(verb, tense, p) {
  return tense === 'future' ? `do të ${verb.subj[p]}` : verb[tense][p];
}
/** With its pronoun, the way it is recorded: "Ne punuam". */
export const phrase = (verb, tense, p) => `${PERSONS[p].sq} ${form(verb, tense, p)}`;

export function english(verb, tense, p) {
  const who = PERSONS[p].en;
  const be = verb.en.base === 'be';
  if (tense === 'future') return `${who} will ${verb.en.base}`;
  if (tense === 'past') return `${who} ${be ? (p === 0 || p === 2 ? 'was' : 'were') : verb.en.past}`;
  if (be) return `${who} ${['am', 'are', 'is', 'are', 'are', 'are'][p]}`;
  return `${who} ${p === 2 ? verb.en.s3 : verb.en.base}`;
}
const meaning = (verb, tense, p) => english(verb, tense, p) + (PERSONS[p].hint ? ` (${PERSONS[p].hint})` : '');

const ENDINGS = { present: ['-oj', '-on', '-on', '-ojmë', '-oni', '-ojnë'], past: ['-ova', '-ove', '-oi', '-uam', '-uat', '-uan'], future: ['-oj', '-osh', '-ojë', '-ojmë', '-oni', '-ojnë'] };

export function explain(verb, tense, p) {
  const who = (PERSONS[p].label || PERSONS[p].sq).toLowerCase();
  const lead = `**${phrase(verb, tense, p)}** = ${meaning(verb, tense, p)}. `;
  if (verb.regular) return `${lead}Regular -oj verb: with *${who}* the ending is **${ENDINGS[tense][p]}**${tense === 'future' ? ', after *do të*' : ''}.`;
  const set = [0, 1, 2, 3, 4, 5].map((i) => (tense === 'future' ? verb.subj[i] : verb[tense][i])).join(', ');
  return `${lead}Irregular, so learn the set: ${tense === 'future' ? 'do të + ' : ''}${set}.${verb.note ? ` ${verb.note}` : ''}`;
}

export const keyOf = (verb, tense, p) => `${verb.sq}:${tense}:${p}`;

/** Known level of a form: 0 new … 3 solid. stats = { key: level } */
const level = (stats, verb, tense, p) => Number(stats[keyOf(verb, tense, p)]) || 0;
/** Share of a verb's six forms that are known in a tense, 0..1 */
export function mastery(stats, verb, tense) {
  return [0, 1, 2, 3, 4, 5].reduce((n, p) => n + Math.min(2, level(stats, verb, tense, p)), 0) / 12;
}

/** The verbs in play: four to start with, one more for every verb that is mostly known. */
export function activeVerbs(verbs, stats, tense) {
  const known = verbs.filter((v) => mastery(stats, v, tense) >= 0.75).length;
  return verbs.slice(0, Math.min(verbs.length, 4 + known));
}

/** n questions: weakest forms first. New forms are chosen from options, known ones are typed. */
export function drill(verbs, stats, tenses, n = 10, random = Math.random) {
  const pool = [];
  for (const tense of tenses) for (const verb of verbs) for (let p = 0; p < 6; p++) pool.push({ verb, tense, p, rank: level(stats, verb, tense, p) + random() * 1.5 });
  pool.sort((a, b) => a.rank - b.rank);
  return pool.slice(0, n).map((q) => question(q, level(stats, q.verb, q.tense, q.p), random));
}

function question({ verb, tense, p }, known, random) {
  const right = form(verb, tense, p);
  const key = keyOf(verb, tense, p);
  if (known >= 1) {
    const who = [PERSONS[p].sq, ...(PERSONS[p].also || [])];
    return { type: 'type', direction: 'en2sq', prompt: `${meaning(verb, tense, p)} · ${verb.sq}`, answers: [phrase(verb, tense, p), right, ...who.slice(1).map((w) => `${w} ${right}`)], explain: explain(verb, tense, p), key };
  }
  // wrong options: the same verb with other persons first, then other tenses
  const others = [];
  for (const t of [tense, ...['present', 'past', 'future'].filter((x) => x !== tense)]) {
    const row = [0, 1, 2, 3, 4, 5].map((i) => form(verb, t, i)).filter((f) => f !== right && !others.includes(f));
    row.sort(() => random() - 0.5);
    for (const f of row) if (!others.includes(f)) others.push(f);
  }
  const options = others.slice(0, 3);
  const answer = Math.floor(random() * 4);
  options.splice(answer, 0, right);
  return { type: 'fill', sentence: `${PERSONS[p].sq} ___`, en: meaning(verb, tense, p), options, answer, explain: explain(verb, tense, p), key };
}
