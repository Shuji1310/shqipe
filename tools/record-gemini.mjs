// Records the course with Google's Gemini voices, a round at a time within the free limit.
// Run by .github/workflows/record.yml, which keeps the clips on the branch "voices" until all are there.
//   LIST=list.json OUT=audio MAX=0 GEMINI_API_KEY=… node tools/record-gemini.mjs
// Several texts go into one request with long pauses between them; the sound is cut at those pauses.
// A batch is only accepted when the pauses are unmistakable and every piece has a believable length.
// ALONE=6 (needs billing): six requests at a time, large ones; cut-voices.mjs cuts the sound afterwards.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const MODEL = 'gemini-3.8-flash-tts';
export const VOICES = { a: 'Aoede', i: 'Charon' };
const STYLE = 'a friendly native Albanian teacher from Tirana, standard Albanian, clear and natural, unhurried';
export const RATE = 24000;
const FRAME = RATE / 100; // 10 ms

/** What is read aloud: no English asides, "i tij / e tij" as a list. Same rules as build-audio.py. */
export function spoken(text) {
  if (text === 'x') return 'xë'; // the letter's name; by itself it was read as "xh"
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

/**
 * Cut where the texts themselves say the cuts must be. A pause inside a story line can be as long as the
 * pause between two lines, so the length of a pause is not enough: of all ways to pick n-1 pauses, take the
 * one where every piece lasts as long as its text needs. Where another way is nearly as good, the texts it
 * would cut differently come back as null.
 * times (optional): [{ start, end }] in seconds per text, as a listening model heard them.
 */
export function align(samples, texts, times = null) {
  const n = texts.length;
  if (n === 1) return cut(samples, 1);
  const loud = [];
  for (let i = 0; i + FRAME <= samples.length; i += FRAME) { let s = 0; for (let k = 0; k < FRAME; k++) s += samples[i + k] ** 2; loud.push(Math.sqrt(s / FRAME)); }
  const floor = Math.max(60, loud.reduce((m, x) => Math.max(m, x), 0) * 0.012);
  const first = loud.findIndex((x) => x > floor); const last = loud.findLastIndex((x) => x > floor);
  if (first < 0) throw new Error('silence');
  const gaps = [];
  for (let i = first, from = -1; i <= last; i++) { if (loud[i] <= floor) { if (from < 0) from = i; } else if (from >= 0) { if (i - from >= 25) gaps.push([from, i]); from = -1; } }
  if (gaps.length < n - 1) throw new Error(`only ${gaps.length} pauses for ${n} texts`);
  // speech time (without the pauses of 0.25 s and more) up to each border
  const borders = [[first, first], ...gaps, [last + 1, last + 1]];
  const talk = [0]; for (let i = 1; i < borders.length; i++) talk.push(talk[i - 1] + borders[i][0] - borders[i - 1][1]);
  const need = texts.map((t) => 12 + [...t].filter((c) => /[\p{L}\d]/u.test(c)).length * 6);
  const scale = talk.at(-1) / need.reduce((x, y) => x + y, 0);
  const inner = texts.map((t) => (t.match(/[.,!?;:…]+(?=\s+\S)/g) || []).length);
  const cost = (k, i, j) => { // text k from border i to border j
    const r = Math.log((talk[j] - talk[i]) / (need[k] * scale));
    const long = j < borders.length - 1 ? Math.max(0, 1 - (borders[j][1] - borders[j][0]) / 80) : 0; // a border should be a long pause
    const extra = Math.max(0, j - i - 1 - inner[k]); // more pauses inside than the text has commas and full stops
    let off = 0;
    if (times && k < n - 1) { // how far this pause is from the moment the listener heard the next text begin
      const [from, to] = [Math.min(times[k].end, times[k + 1].start), Math.max(times[k].end, times[k + 1].start)];
      const d = Math.max(0, from - borders[j][1] / 100, borders[j][0] / 100 - to);
      off = Math.min(8, (d / 0.5) ** 2);
    }
    return r * r * 6 + long * 1.5 + extra * 1.2 + off;
  };
  const B = borders.length; // four best ways to have the first k texts end at border j
  let row = Array.from({ length: B }, (_, j) => (j === 0 ? [{ c: 0, path: [0] }] : []));
  for (let k = 0; k < n; k++) {
    const next = Array.from({ length: B }, () => []);
    for (let j = k + 1; j < B; j++) {
      const ways = [];
      for (let i = Math.max(k, j - 8); i < j; i++) for (const w of row[i]) ways.push({ c: w.c + cost(k, i, j), path: [...w.path, j] });
      next[j] = ways.sort((x, y) => x.c - y.c).slice(0, 4);
    }
    row = next;
  }
  const [best, ...others] = row[B - 1];
  if (!best) throw new Error('no way to cut');
  if (best.c / n > 0.9) throw new Error(`pieces do not fit the texts (${(best.c / n).toFixed(2)})`);
  const close = others.filter((w) => w.c - best.c < 1);
  const doubt = (k) => close.some((w) => w.path[k] !== best.path[k] || w.path[k + 1] !== best.path[k + 1]);
  return best.path.slice(1).map((j, k) => (doubt(k) ? null : samples.slice(Math.max(0, borders[best.path[k]][1] - 6) * FRAME, Math.min(loud.length, borders[j][0] + 14) * FRAME)));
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

export function mp3(samples, file) {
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
    // The first paid level allows 10 requests a minute and 100 a day, so: many texts in each. The sound is only
    // stored here (OUT/raw); cut-voices.mjs cuts it, and can do that again without asking for new sound.
    const raw = `${out}/raw`; mkdirSync(raw, { recursive: true });
    const waiting = new Set(readdirSync(raw).filter((f) => f.endsWith('.json')).flatMap((f) => JSON.parse(readFileSync(`${raw}/${f}`, 'utf8')).clips.map((x) => `${x.voice}:${x.key}`)));
    log.failed ??= {}; // "voice:key" -> how often it could not be cut or was not understood: smaller batches for those
    const jobs = [];
    for (const all of [queue.i, queue.a]) {
      const q = all.filter((x) => !waiting.has(`${x.voice}:${x.key}`));
      const often = (x) => Math.min(3, log.failed[`${x.voice}:${x.key}`] || 0);
      for (const again of [0, 1, 2, 3]) for (const plain of [true, false]) {
        const group = q.filter((x) => often(x) === again && isPlain(spoken(x.text)) === plain);
        const size = [[30, 8], [10, 4], [4, 1], [1, 1]][again][plain ? 0 : 1];
        for (let i = 0; i < group.length; i += size) jobs.push(group.slice(i, i + size));
      }
    }
    console.log(`${jobs.length} requests planned`);
    let stop = null; let slot = Date.now(); let made = 0;
    const worker = async () => {
      while (jobs.length && !stop && asked < max && Date.now() < until) {
        const job = jobs.shift(); asked += 1;
        slot = Math.max(slot, Date.now()) + 6300;
        const pause = slot - 6300 - Date.now();
        await new Promise((r) => { setTimeout(r, Math.max(0, pause)); });
        try {
          const sound = await speak(VOICES[job[0].voice], job.map((x) => spoken(x.text)));
          const name = `${raw}/${job[0].voice}-${job[0].key}`;
          const r = spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 's16le', '-ar', String(RATE), '-ac', '1', '-i', '-', `${name}.flac`], { input: Buffer.from(sound.buffer, sound.byteOffset, sound.byteLength) });
          if (r.status !== 0) throw new Stop(`ffmpeg: ${r.stderr}`);
          writeFileSync(`${name}.json`, JSON.stringify({ clips: job.map(({ voice, key, text }) => ({ voice, key, text })) }));
          made += job.length; console.log(`${asked}: ${job.length} texts, ${(sound.length / RATE).toFixed(0)} s`);
        } catch (e) { if (e instanceof Stop) stop ??= e; else console.log(`${job.length} texts not made: ${e.message}`); }
      }
    };
    await Promise.all(Array.from({ length: alone }, worker));
    if (stop) console.log(`stopped: ${stop.message}`);
    console.log(`${asked} requests, ${made} texts to cut, ${jobs.length} requests left for later`);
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
