// Listens to the recorded clips: a Gemini text model writes down what it hears, without being told the text.
//   LIST=list.json OUT=clips GEMINI_API_KEY=… node tools/check-voices.mjs     (needs billing)
// Result: OUT/heard.json { "voice:key": what was heard }. A clip that is recorded again must lose its entry.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { normalize, stripDiacritics } from '../js/check.js';
import { spoken } from './record-gemini.mjs';

const API = 'https://generativelanguage.googleapis.com/v1beta';
const headers = { 'x-goog-api-key': process.env.GEMINI_API_KEY, 'Content-Type': 'application/json' };
const flat = (t) => stripDiacritics(normalize(spoken(t), { lang: 'sq' })).replace(/\s+/g, '');
/** 1 = the same letters, 0 = nothing alike */
export function alike(a, b) {
  const x = flat(a); const y = flat(b);
  let row = Array.from({ length: y.length + 1 }, (_, i) => i);
  for (let i = 1; i <= x.length; i++) { const next = [i]; for (let j = 1; j <= y.length; j++) next[j] = Math.min(next[j - 1] + 1, row[j] + 1, row[j - 1] + (x[i - 1] === y[j - 1] ? 0 : 1)); row = next; }
  return 1 - row[y.length] / Math.max(1, x.length, y.length);
}

/** Few enough letters off to be the listener's slip, not the voice's: none in a tiny word, one in a word, a fifth in a sentence. */
export const heardRight = (text, heard) => { const n = Math.max(flat(text).length, flat(heard).length, 1); return Math.round((1 - alike(text, heard)) * n) <= Math.max(n < 4 ? 0 : 1, Math.floor(n * 0.2)); };
const DIGITS = { 1: 'një', 2: 'dy', 3: 'tre', 4: 'katër', 5: 'pesë', 6: 'gjashtë', 7: 'shtatë', 8: 'tetë', 9: 'nëntë', 10: 'dhjetë', 12: 'dymbëdhjetë', 15: 'pesëmbëdhjetë', 20: 'njëzet', 30: 'tridhjetë', 40: 'dyzet', 50: 'pesëdhjetë', 100: 'njëqind', 200: 'dyqind', 500: 'pesëqind', 1000: 'njëmijë' };

const PROMPT = 'Write down exactly what is said in this Albanian recording, in standard Albanian spelling. It can be a single short word. Write numbers as words. Only the words that are said, nothing else.';
const tokens = { in: 0, out: 0 };
/** What a model hears in these clips -> Map(clip -> text) */
async function listen(model, clips) {
  const queue = [...clips]; const out = new Map(); const turns = new Map(); let stop = '';
  const until = Date.now() + 25 * 60000;
  const worker = async () => {
    while (queue.length && !stop && Date.now() < until) {
      const x = queue.shift(); const turn = (turns.get(x) || 0) + 1; turns.set(x, turn);
      const res = await fetch(`${API}/models/${model}:generateContent`, { method: 'POST', headers, body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ inlineData: { mimeType: 'audio/mp3', data: readFileSync(`${process.env.OUT}/${x.voice}/${x.key}.mp3`).toString('base64') } }, { text: PROMPT }] }],
        generationConfig: { temperature: 0, ...(model.startsWith('gemini-2') ? {} : { thinkingConfig: { thinkingLevel: 'low' } }) },
      }) }).catch((e) => ({ ok: false, status: 599, json: async () => ({ error: { message: e.message } }) }));
      const a = await res.json().catch(() => ({}));
      if (res.ok) {
        const text = (a.candidates?.[0]?.content?.parts || []).filter((q) => !q.thought).map((q) => q.text || '').join(' ').trim();
        out.set(x, text.replace(/\d+/g, (n) => DIGITS[n] || n));
        tokens.in += a.usageMetadata?.promptTokenCount || 0; tokens.out += (a.usageMetadata?.candidatesTokenCount || 0) + (a.usageMetadata?.thoughtsTokenCount || 0);
      } else if ((res.status === 429 || res.status >= 500) && turn < 6) { queue.push(x); await new Promise((r) => { setTimeout(r, 5000 * turn); }); } else stop = `${res.status} ${JSON.stringify(a.error || {}).slice(0, 400)}`;
    }
  };
  await Promise.all(Array.from({ length: 12 }, worker));
  if (stop) console.log(`${model} stopped: ${stop}`);
  return out;
}

async function main() {
  const models = (process.env.MODELS || 'gemini-3.8-flash gemini-3.7-flash gemini-3.6-flash').split(' ');
  const { LIST, OUT } = process.env; const id = (x) => `${x.voice}:${x.key}`;
  const list = JSON.parse(readFileSync(LIST, 'utf8')).filter((x) => existsSync(`${OUT}/${x.voice}/${x.key}.mp3`));
  const file = `${OUT}/heard.json`; const heard = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {};
  const poor = () => list.filter((x) => id(x) in heard && !heardRight(x.text, heard[id(x)]));
  for (const [n, model] of models.entries()) {
    const clips = n ? poor() : list.filter((x) => !(id(x) in heard));
    for (const [x, text] of await listen(model, clips)) if (!(id(x) in heard) || alike(x.text, text) > alike(x.text, heard[id(x)])) heard[id(x)] = text;
    console.log(`${model}: ${clips.length} listened to, ${poor().length} not heard right`);
    writeFileSync(file, JSON.stringify(heard));
  }
  console.log(`${list.length} clips, tokens ${tokens.in} in, ${tokens.out} out`);
  for (const x of poor()) console.log(`${alike(x.text, heard[id(x)]).toFixed(2)} ${id(x)} "${x.text}" -> "${heard[id(x)]}"`);
  if (process.env.REDO === 'true') { // forget the bad ones: the recorder makes them again
    const logFile = `${OUT}/recorded.json`; const log = JSON.parse(readFileSync(logFile, 'utf8'));
    // Rushed clips too: more than 19 letters a second is too fast for a learner.
    log.rushed ??= {};
    const rushed = list.filter((x) => { const n = spoken(x.text).replace(/[^\p{L}]/gu, '').length; const sec = log.clips[id(x)] - 0.2; return sec > 0 && n > 5 && n / sec > 19 && !log.rushed[id(x)]; });
    for (const x of rushed) { log.rushed[id(x)] = 1; console.log(`too fast: "${x.text}" ${log.clips[id(x)]} s`); }
    log.failed ??= {};
    // After three tries the listener is the one who is wrong (single letters, names): the clip stays.
    const bad = [...new Set([...poor(), ...rushed])].filter((x) => (log.failed[id(x)] || 0) < 3); for (const x of bad) { delete log.clips[id(x)]; delete heard[id(x)]; log.failed[id(x)] = (log.failed[id(x)] || 0) + 1; }
    writeFileSync(logFile, JSON.stringify(log)); writeFileSync(file, JSON.stringify(heard));
    console.log(`${bad.length} will be recorded again`);
  }
}
if (process.env.LIST) await main();
