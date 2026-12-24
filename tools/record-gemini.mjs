// Records the course with Google's Gemini voices, a round at a time within the free limit.
// Run by .github/workflows/record.yml, which keeps the clips on the branch "voices" until all are there.
//   LIST=list.json OUT=audio MAX=0 GEMINI_API_KEY=… node tools/record-gemini.mjs
// Several texts go into one request with long pauses between them; the sound is cut at those pauses.
// A batch is only accepted when the pauses are unmistakable and every piece has a believable length.
// ALONE=6 (needs billing): six requests at a time; a text with a pause inside gets a request of its own.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const MODEL = 'gemini-3.8-flash-tts';
export const VOICES = { a: 'Aoede', i: 'Charon' };
const STYLE = 'a friendly native Albanian teacher from Tirana, standard Albanian, clear and natural, unhurried';
const RATE = 24000;
const FRAME = RATE / 100; // 10 ms

/** What is read aloud: no English asides, "i tij / e tij" as a list. Same rules as build-audio.py. */
export function spoken(text) {
  return text.replace(/\([^)]*\)/g, ' ').replace(/\s*\/\s*/g, ', ').replace(/[—–]/g, ', ').replace(/\s+/g, ' ').replace(/^[ ,]+|[ ,]+$/g, '');
}

/** 16-bit samples of a WAV file */
export function pcm(wav) {
  let at = 12;
  while (at + 8 <= wav.length) {
    const size = wav.readUInt32LE(at + 4);
    if (wav.toString('latin1', at, at + 4) === 'data') { const end = Math.min(wav.length, at + 8 + size); return new Int16Array(wav.buffer.slice(wav.byteOffset + at + 8, wav.byteOffset + end - ((end - at) % 2))); }
    at += 8 + size + (size % 2);
  }
  throw new Error('not a WAV file');
}

/** Cut at the n-1 longest silences -> [Int16Array] or throws when they do not stand out. */
export function cut(samples, n) {
  const loud = [];
  for (let i = 0; i + FRAME <= samples.length; i += FRAME) { let s = 0; for (let k = 0; k < FRAME; k++) s += samples[i + k] ** 2; loud.push(Math.sqrt(s / FRAME)); }
  const floor = Math.max(60, loud.reduce((m, x) => Math.max(m, x), 0) * 0.012);
  const first = loud.findIndex((x) => x > floor);
  const last = loud.findLastIndex((x) => x > floor);
  if (first < 0) throw new Error('silence');
  const gaps = [];
  for (let i = first, from = -1; i <= last; i++) {
    if (loud[i] <= floor) { if (from < 0) from = i; } else if (from >= 0) { gaps.push([from, i]); from = -1; }
  }
  gaps.sort((x, y) => (y[1] - y[0]) - (x[1] - x[0]));
  const len = (g) => (g ? g[1] - g[0] : 0);
  if (n > 1 && (len(gaps[n - 2]) < 45 || len(gaps[n - 2]) < len(gaps[n - 1]) * 1.3)) throw new Error(`pauses unclear (${len(gaps[n - 2])} / ${len(gaps[n - 1])})`);
  const at = gaps.slice(0, n - 1).sort((x, y) => x[0] - y[0]);
  const parts = [];
  let from = first;
  for (const g of [...at, [last + 1, 0]]) { parts.push(samples.slice(Math.max(0, from - 6) * FRAME, Math.min(loud.length, g[0] + 14) * FRAME)); from = g[1]; }
  return parts;
}

/** True for a text that is said in one breath: no comma or full stop inside. */
export const isPlain = (text) => !/[.,!?;:…]\s+\S/.test(text) && text.length < 60;

/** Same loudness for every clip, soft edges. */
export function level(clip) {
  let peak = 1; let sum = 0; let count = 0;
  for (const x of clip) { const a = Math.abs(x); if (a > peak) peak = a; if (a > 300) { sum += x * x; count += 1; } }
  const gain = Math.min(4200 / Math.sqrt(sum / Math.max(1, count)), 29000 / peak);
  const fade = FRAME * 2;
  return clip.map((x, i) => Math.round(x * gain * Math.min(1, i / fade, (clip.length - 1 - i) / fade)));
}

export function believable(text, seconds) {
  const letters = text.replace(/[^\p{L}]/gu, '').length;
  return seconds > 0.2 + letters * 0.025 && seconds < 1.5 + letters * 0.19;
}

/**
 * The next texts for one request, taken off the queue. log.alone holds the keys of texts from a small
 * batch that could not be cut: each of them is asked by itself, after all the others.
 */
export function nextBatch(q, log) {
  const alone = log.alone || {};
  q.sort((x, y) => (alone[x.key] ? 1 : 0) - (alone[y.key] ? 1 : 0));
  if (q.length && alone[q[0].key]) return [q.shift()];
  const batch = [];
  while (q.length && !alone[q[0].key] && batch.length < log.size && batch.reduce((n, x) => n + x.text.length, 0) < 1100) batch.push(q.shift());
  return batch;
}
/** A batch that could not be cut goes back: a big one in halves, a small one text by text at the end. */
export function giveBack(batch, q, log) {
  if (batch.length < 2) return; // a single text that fails waits for the next round
  if (batch.length <= 4) { log.alone ??= {}; for (const x of batch) log.alone[x.key] = 1; }
  log.size = Math.max(4, Math.floor(batch.length / 2));
  q.unshift(...batch);
}

class Stop extends Error {}
async function speak(voice, texts) {
  for (let turn = 0; turn < 6; turn++) {
    const res = await fetch('https://generativelanguage.googleapis.com/v1beta/interactions', {
      method: 'POST',
      headers: { 'x-goog-api-key': process.env.GEMINI_API_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: MODEL,
        input: [{ type: 'user_input', content: [{ type: 'text', text: texts.map((t) => (/[.!?…]$/.test(t) ? t : `${t}.`)).join(' <long pause> '), annotations: [{ type: 'speech_metadata', style: STYLE }] }] }],
        response_format: { type: 'audio' },
        generation_config: { speech_config: [{ voice }] },
      }),
    });
    const answer = await res.json().catch(() => ({}));
    if (res.ok) {
      const data = answer.steps?.filter((s) => s.type === 'model_output').flatMap((s) => s.content).filter((c) => c.type === 'audio').pop()?.data;
      if (!data) throw new Error('no audio in the answer');
      return pcm(Buffer.from(data, 'base64'));
    }
    const why = JSON.stringify(answer.error || {});
    if (res.status === 429 && /per ?day|PerDay|daily/i.test(why)) throw new Stop(`the free limit for today is used up: ${why.slice(0, 400)}`);
    if (res.status !== 429 && res.status < 500) throw new Stop(`${res.status} ${why.slice(0, 300)}`);
    const wait = Math.min(70, Number(/(\d+(?:\.\d+)?)s\b/.exec(why)?.[1]) || 15 * (turn + 1));
    if (turn === 0) console.log(`wait ${wait} s: ${why.slice(0, 260)}`);
    await new Promise((r) => { setTimeout(r, wait * 1000 + 500); });
  }
  throw new Stop('still refused after several waits');
}

function mp3(samples, file) {
  const r = spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 's16le', '-ar', String(RATE), '-ac', '1', '-i', '-', '-b:a', '48k', file], { input: Buffer.from(samples.buffer, samples.byteOffset, samples.byteLength) });
  if (r.status !== 0) throw new Stop(`ffmpeg: ${r.stderr}`);
}

async function main() {
  const out = process.env.OUT; const file = `${out}/recorded.json`;
  // The free limit counts requests (10 a day), not length: batches grow while the cuts are clean, shrink when not.
  const log = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : { size: 16, clips: {} }; // clips: "voice:key" -> seconds
  const list = JSON.parse(readFileSync(process.env.LIST, 'utf8'));
  const queue = { i: [], a: [] };
  for (const x of list) if (!log.clips[`${x.voice}:${x.key}`]) queue[x.voice].push(x);
  const left = () => queue.i.length + queue.a.length;
  console.log(`${list.length - left()} recorded, ${left()} to go`);
  const max = Number(process.env.MAX) || Infinity; const until = Date.now() + 50 * 60000; let asked = 0;
  const alone = Number(process.env.ALONE) || 0;
  if (alone) {
    // A text with a pause of its own (comma, two sentences) gets its own request; the others go together.
    const jobs = [];
    for (const q of [queue.i, queue.a]) {
      const plain = q.filter((x) => isPlain(spoken(x.text)));
      for (let i = 0; i < plain.length; i += 15) jobs.push(plain.slice(i, i + 15));
      for (const x of q) if (!plain.includes(x)) jobs.push([x]);
    }
    console.log(`${jobs.length} requests planned`);
    const again = new Map(); let stop = null; let bad = 0; let slot = Date.now();
    const save = () => writeFileSync(file, JSON.stringify(log));
    const worker = async () => {
      while (jobs.length && !stop && asked < max && Date.now() < until) {
        const job = jobs.shift(); asked += 1;
        slot = Math.max(slot, Date.now()) + 6300; // ten a minute is what the first paid level allows
        const pause = slot - 6300 - Date.now();
        await new Promise((r) => { setTimeout(r, Math.max(0, pause)); });
        const texts = job.map((x) => spoken(x.text));
        const retry = (list, why) => {
          bad += 1; console.log(`${list.length} again (${why}): ${list.map((x) => x.text).join(' | ').slice(0, 120)}`);
          if (list.length > 1) { const half = Math.ceil(list.length / 2); jobs.push(list.slice(0, half), list.slice(half)); return; }
          const n = (again.get(list[0]) || 0) + 1; again.set(list[0], n);
          if (n < 3) jobs.push(list);
        };
        try {
          const parts = cut(await speak(VOICES[job[0].voice], texts), job.length);
          // One strange length can mean that everything after it has moved up a place: none of it is kept.
          const odd = parts.findIndex((q, i) => !believable(texts[i], q.length / RATE));
          if (odd >= 0) { retry(job, `odd length "${texts[odd]}" ${(parts[odd].length / RATE).toFixed(1)} s`); continue; }
          parts.forEach((q, i) => {
            const { voice, key } = job[i];
            mkdirSync(`${out}/${voice}`, { recursive: true });
            mp3(level(q), `${out}/${voice}/${key}.mp3`);
            log.clips[`${voice}:${key}`] = Number((q.length / RATE).toFixed(2));
          });
          if (asked % 20 === 0) { save(); console.log(`${Object.keys(log.clips).length} recorded, ${jobs.length} requests waiting`); }
        } catch (e) {
          if (e instanceof Stop) { stop ??= e; break; }
          retry(job, e.message);
        }
      }
    };
    await Promise.all(Array.from({ length: alone }, worker));
    save();
    if (stop) console.log(`stopped: ${stop.message}`);
    const seconds = Object.values(log.clips).reduce((n, x) => n + x, 0);
    console.log(`${asked} requests, ${bad} not good, ${Object.keys(log.clips).length} clips recorded (${Math.round(seconds)} s of sound), ${list.filter((x) => !log.clips[`${x.voice}:${x.key}`]).length} to go`);
    return;
  }
  try {
    while (left() && asked < max && Date.now() < until) {
      const q = queue.i.length ? queue.i : queue.a;
      const batch = nextBatch(q, log);
      const texts = batch.map((x) => spoken(x.text));
      asked += 1;
      const sound = await speak(VOICES[batch[0].voice], texts);
      let parts;
      try { parts = cut(sound, batch.length); } catch (e) {
        console.log(`${batch.length} texts not cut: ${e.message}`);
        mkdirSync('rejected', { recursive: true });
        mp3(sound, `rejected/${asked}.mp3`); writeFileSync(`rejected/${asked}.txt`, `${e.message}\n${texts.join('\n')}\n`);
        giveBack(batch, q, log);
        writeFileSync(file, JSON.stringify(log));
        continue;
      }
      let odd = 0;
      parts.forEach((p, i) => {
        const { voice, key } = batch[i];
        const seconds = p.length / RATE;
        if (!believable(texts[i], seconds)) { console.log(`odd length, later again: "${texts[i]}" ${seconds.toFixed(1)} s`); odd += 1; return; }
        mkdirSync(`${out}/${voice}`, { recursive: true });
        mp3(level(p), `${out}/${voice}/${key}.mp3`);
        log.clips[`${voice}:${key}`] = Number(seconds.toFixed(2));
      });
      console.log(`${batch.length} texts, ${odd} odd`);
      if (!odd) log.size = Math.min(40, Math.max(log.size, Math.ceil(batch.length * 1.5)));
      writeFileSync(file, JSON.stringify(log));
    }
  } catch (e) { if (!(e instanceof Stop)) throw e; console.log(`stopped: ${e.message}`); }
  writeFileSync(file, JSON.stringify(log));
  console.log(`${asked} requests this round, ${Object.keys(log.clips).length} clips recorded, ${left()} to go`);
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
