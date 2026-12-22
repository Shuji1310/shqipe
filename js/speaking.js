// Picks sentences to say out loud from the lessons the learner has done.
import { speakable } from './speech-match.js';

/** Every sentence of a lesson that has an English meaning -> [{ sq, en }], no repeats. */
export function lessonSentences(lesson) {
  const out = new Map();
  const add = (sq, en) => { const k = String(sq || '').trim(); if (en && speakable(k) && !out.has(k.toLowerCase())) out.set(k.toLowerCase(), { sq: k, en: String(en) }); };
  for (const s of lesson?.rule?.sections || []) for (const x of s.examples || []) add(x.sq, x.en);
  for (const e of lesson?.exercises || []) {
    if (e.type === 'listen') add(e.sq, e.en);
    if (e.type === 'bank') { if (e.direction === 'en2sq') add(e.answer, e.prompt); else add(e.prompt, e.answer); }
    if (e.type === 'fill') add(String(e.sentence).replace('___', e.options[e.answer]), e.en);
  }
  return [...out.values()];
}

export function shuffled(list) {
  const out = list.slice();
  for (let i = out.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [out[i], out[j]] = [out[j], out[i]]; }
  return out;
}

export const speakExercise = (s) => ({ type: 'speak', sq: s.sq, en: s.en });

/** A lesson's exercises with two sentences to say: one past the middle, one at the end. */
export function withSpeaking(exercises, lesson) {
  // The first lessons have few sentences: their longer words fill up.
  const words = (lesson?.vocab || []).filter((w) => /^[\p{L} ]{5,}$/u.test(w.sq));
  const said = [...shuffled(lessonSentences(lesson)), ...shuffled(words)].slice(0, 2).map(speakExercise);
  const out = exercises.slice();
  if (said[0]) out.splice(Math.min(9, out.length), 0, said[0]);
  if (said[1]) out.push(said[1]);
  return out;
}
