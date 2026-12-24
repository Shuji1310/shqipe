// Cuts the sound that record-gemini.mjs stored in OUT/raw into clips. A listening model says when each text begins.
//   OUT=clips GEMINI_API_KEY=… node tools/cut-voices.mjs       TRIAL=true: test on finished clips glued together
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { RATE, align, believable, isPlain, level, mp3, spoken } from './record-gemini.mjs';

const { OUT } = process.env; const MODEL = 'gemini-3.8-flash';
const ff = (args, input) => { const r = spawnSync('ffmpeg', ['-y', '-loglevel', 'error', ...args], { input, maxBuffer: 1e9 }); if (r.status !== 0) throw new Error(`ffmpeg: ${r.stderr}`); return r.stdout; };
const decode = (file) => { const b = ff(['-i', file, '-f', 's16le', '-ar', String(RATE), '-ac', '1', '-']); return new Int16Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length - (b.length % 2))); };

/** [{ start, end }] in seconds for each text */
async function when(samples, texts) {
  const sound = ff(['-f', 's16le', '-ar', String(RATE), '-ac', '1', '-i', '-', '-b:a', '64k', '-f', 'mp3', '-'], Buffer.from(samples.buffer, samples.byteOffset, samples.byteLength));
  const ask = `This Albanian recording is ${(samples.length / RATE).toFixed(1)} seconds long. These ${texts.length} texts are read in it, in this order:\n${texts.map((t, i) => `${i + 1}. ${t}`).join('\n')}\nGive for every text the second at which it starts and the second at which it ends, with one decimal.`;
  for (let turn = 1; turn < 6; turn++) {
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`, { method: 'POST', headers: { 'x-goog-api-key': process.env.GEMINI_API_KEY, 'Content-Type': 'application/json' }, body: JSON.stringify({
      contents: [{ role: 'user', parts: [{ inlineData: { mimeType: 'audio/mp3', data: sound.toString('base64') } }, { text: ask }] }],
      generationConfig: { temperature: 0, thinkingConfig: { thinkingLevel: 'low' }, responseMimeType: 'application/json', responseSchema: { type: 'ARRAY', items: { type: 'OBJECT', properties: { number: { type: 'INTEGER' }, start: { type: 'NUMBER' }, end: { type: 'NUMBER' } }, required: ['number', 'start', 'end'] } } },
    }) }).catch((e) => ({ ok: false, status: 599, json: async () => ({ error: e.message }) }));
    const a = await res.json().catch(() => ({}));
    if (res.ok) {
      let t = []; try { t = JSON.parse(a.candidates[0].content.parts.filter((p) => !p.thought).map((p) => p.text || '').join('')); } catch { /* asked again */ }
      if (t.length === texts.length && t.every((x, i) => x.number === i + 1 && x.end <= samples.length / RATE + 2)) return t;
    } else if (res.status !== 429 && res.status < 500) throw new Error(`${res.status} ${JSON.stringify(a.error).slice(0, 300)}`);
    await new Promise((r) => { setTimeout(r, 3000 * turn); });
  }
  return null;
}
/** One piece per text; null where the cut is in doubt. */
async function pieces(samples, texts) {
  const times = await when(samples, texts);
  const parts = align(samples, texts, times);
  // a strange length: the border with the neighbours is wrong too
  const odd = parts.map((p, i) => p && !believable(texts[i], p.length / RATE));
  return parts.map((p, i) => (odd[i] || odd[i - 1] || odd[i + 1] ? null : p));
}
const pool = async (jobs, work) => { await Promise.all(Array.from({ length: 6 }, async () => { while (jobs.length) await work(jobs.shift()); })); };

if (process.env.TRIAL === 'true') {
  const list = JSON.parse(readFileSync(process.env.LIST, 'utf8')).filter((x) => existsSync(`${OUT}/${x.voice}/${x.key}.mp3`)).map((x) => ({ ...x, t: spoken(x.text) }));
  const edge = (p) => { let a = 0; let b = p.length - 1; while (a < b && Math.abs(p[a]) < 200) a++; while (b > a && Math.abs(p[b]) < 200) b--; return p.slice(a, b + 1); };
  const jobs = [];
  for (const plain of [false, true]) for (let k = 0; k < 12; k++) jobs.push([plain, list.filter((x) => isPlain(x.t) === plain).sort(() => Math.random() - 0.5).slice(0, plain ? 30 : 8)]);
  const score = {};
  await pool(jobs, async ([plain, pick]) => {
    const parts = []; const truth = [];
    for (const x of pick) { const p = edge(decode(`${OUT}/${x.voice}/${x.key}.mp3`)); truth.push(p.length); parts.push(p, new Int16Array(Math.round((0.55 + Math.random() * 0.5) * RATE))); }
    const all = new Int16Array(parts.reduce((n, p) => n + p.length, 0)); let at = 0; for (const p of parts) { all.set(p, at); at += p.length; }
    let how;
    try { const out = await pieces(all, pick.map((x) => x.t)); const bad = out.flatMap((p, i) => (p && Math.abs(p.length - truth[i] - 0.2 * RATE) > 0.3 * RATE ? [pick[i].t] : [])); how = { wrong: bad.length, doubt: out.filter((p) => !p).length }; how.right = pick.length - how.wrong - how.doubt; if (bad.length) console.log('wrong:', bad.join(' | ')); } catch (e) { how = { refused: pick.length }; console.log(e.message); }
    const name = plain ? '30 short texts' : '8 story lines'; score[name] ??= {}; for (const [k, n] of Object.entries(how)) score[name][k] = (score[name][k] || 0) + n;
  });
  console.log(JSON.stringify(score));
} else {
  const raw = `${OUT}/raw`; const file = `${OUT}/recorded.json`; const log = JSON.parse(readFileSync(file, 'utf8')); log.failed ??= {};
  let good = 0; let lost = 0;
  await pool(existsSync(raw) ? readdirSync(raw).filter((f) => f.endsWith('.json')) : [], async (f) => {
    const { clips } = JSON.parse(readFileSync(`${raw}/${f}`, 'utf8')); const flac = `${raw}/${f.replace('.json', '.flac')}`;
    try {
      const parts = await pieces(decode(flac), clips.map((x) => spoken(x.text)));
      const doubt = clips.filter((_, i) => !parts[i]); for (const x of doubt) log.failed[`${x.voice}:${x.key}`] = (log.failed[`${x.voice}:${x.key}`] || 0) + 1;
      if (doubt.length) console.log(`in doubt: ${doubt.map((x) => x.text).join(' | ')}`);
      parts.forEach((p, i) => { if (!p) return; const { voice, key } = clips[i]; mkdirSync(`${OUT}/${voice}`, { recursive: true }); mp3(level(p), `${OUT}/${voice}/${key}.mp3`); log.clips[`${voice}:${key}`] = Number((p.length / RATE).toFixed(2)); });
      good += clips.length - doubt.length; lost += doubt.length;
    } catch (e) { // recorded again in a smaller batch
      for (const x of clips) log.failed[`${x.voice}:${x.key}`] = (log.failed[`${x.voice}:${x.key}`] || 0) + 1;
      lost += clips.length; console.log(`${clips.length} texts not cut (${e.message}): ${clips.map((x) => x.text).join(' | ').slice(0, 160)}`);
      mkdirSync('rejected', { recursive: true }); writeFileSync(`rejected/${f}`, readFileSync(`${raw}/${f}`)); writeFileSync(`rejected/${f.replace('.json', '.flac')}`, readFileSync(flac));
    }
    rmSync(flac); rmSync(`${raw}/${f}`);
  });
  writeFileSync(file, JSON.stringify(log));
  console.log(`${good} clips cut, ${lost} to record again, ${Object.keys(log.clips).length} clips in all`);
}
