// Records the course with Google's Gemini voices, a round at a time within the free limit.
// Run by .github/workflows/record.yml, which keeps the clips on the branch "voices" until all are there.
//   LIST=list.json OUT=audio MAX=0 GEMINI_API_KEY=… node tools/record-gemini.mjs
// Several texts go into one request with long pauses between them; the sound is cut at those pauses.
// A batch is only accepted when the pauses are unmistakable and every piece has a believable length.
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

async function main() {
  const out = process.env.OUT; const doneFile = `${out}/recorded.json`;
  const done = existsSync(doneFile) ? JSON.parse(readFileSync(doneFile, 'utf8')) : {}; // "voice:key" -> seconds
  const todo = JSON.parse(readFileSync(process.env.LIST, 'utf8')).filter((x) => !done[`${x.voice}:${x.key}`]);
  console.log(`${Object.keys(done).length} recorded, ${todo.length} to go`);
  const batches = [];
  for (const v of ['i', 'a']) {
    let now = [];
    for (const x of todo.filter((t) => t.voice === v)) {
      if (now.length >= 12 || now.reduce((n, y) => n + y.text.length, 0) + x.text.length > 420) { batches.push(now); now = []; }
      now.push(x);
    }
    if (now.length) batches.push(now);
  }
  const max = Number(process.env.MAX) || Infinity; const until = Date.now() + 50 * 60000; let asked = 0;
  try {
    while (batches.length && asked < max && Date.now() < until) {
      const batch = batches.shift(); const texts = batch.map((x) => spoken(x.text)); asked += 1;
      const sound = await speak(VOICES[batch[0].voice], texts);
      let parts = null;
      try {
        parts = cut(sound, batch.length);
        const odd = parts.findIndex((p, i) => !believable(texts[i], p.length / RATE));
        if (odd >= 0) throw new Error(`"${texts[odd]}" lasts ${(parts[odd].length / RATE).toFixed(1)} s`);
      } catch (e) {
        console.log(`again, smaller (${batch.length}): ${e.message}`);
        const half = Math.ceil(batch.length / 2);
        if (batch.length > 1) batches.unshift(batch.slice(0, half), batch.slice(half));
        continue; // a single text that fails is tried again in the next round
      }
      parts.forEach((p, i) => {
        const { voice, key } = batch[i];
        mkdirSync(`${out}/${voice}`, { recursive: true });
        const r = spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 's16le', '-ar', String(RATE), '-ac', '1', '-i', '-', '-b:a', '48k', `${out}/${voice}/${key}.mp3`], { input: Buffer.from(level(p).buffer) });
        if (r.status !== 0) throw new Stop(`ffmpeg: ${r.stderr}`);
        done[`${voice}:${key}`] = Number((p.length / RATE).toFixed(2));
      });
      writeFileSync(doneFile, JSON.stringify(done));
    }
  } catch (e) { if (!(e instanceof Stop)) throw e; console.log(`stopped: ${e.message}`); }
  console.log(`${asked} requests this round, ${Object.keys(done).length} clips recorded in all`);
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
