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

async function main() {
  let model = process.env.MODEL;
  if (!model) {
    const all = (await (await fetch(`${API}/models?pageSize=1000`, { headers })).json()).models || [];
    const flash = all.filter((m) => /^models\/gemini-[\d.]+-flash$/.test(m.name) && m.supportedGenerationMethods?.includes('generateContent')).map((m) => m.name.slice(7));
    model = flash.sort((a, b) => parseFloat(b.split('-')[1]) - parseFloat(a.split('-')[1]))[0];
    console.log('models:', flash.join(' '), '-> using', model);
  }
  const { LIST, OUT } = process.env;
  const list = JSON.parse(readFileSync(LIST, 'utf8')).filter((x) => existsSync(`${OUT}/${x.voice}/${x.key}.mp3`));
  const file = `${OUT}/heard.json`; const heard = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {};
  const queue = list.filter((x) => !(`${x.voice}:${x.key}` in heard)); const tokens = { in: 0, out: 0 }; let stop = '';
  console.log(`${list.length} clips, ${queue.length} to listen to`);
  const until = Date.now() + 25 * 60000;
  const worker = async () => {
    while (queue.length && !stop && Date.now() < until) {
      const x = queue.shift(); x.turn = (x.turn || 0) + 1;
      const res = await fetch(`${API}/models/${model}:generateContent`, { method: 'POST', headers, body: JSON.stringify({
        contents: [{ role: 'user', parts: [
          { inlineData: { mimeType: 'audio/mp3', data: readFileSync(`${OUT}/${x.voice}/${x.key}.mp3`).toString('base64') } },
          { text: 'Write down exactly what is said in this Albanian recording, in standard Albanian spelling. It can be a single short word. Write numbers as words. Only the words that are said, nothing else.' }] }],
        generationConfig: { temperature: 0, thinkingConfig: { thinkingLevel: 'low' } },
      }) }).catch((e) => ({ ok: false, status: 599, json: async () => ({ error: { message: e.message } }) }));
      const a = await res.json().catch(() => ({}));
      if (res.ok) {
        heard[`${x.voice}:${x.key}`] = (a.candidates?.[0]?.content?.parts || []).filter((p) => !p.thought).map((p) => p.text || '').join(' ').trim();
        tokens.in += a.usageMetadata?.promptTokenCount || 0; tokens.out += (a.usageMetadata?.candidatesTokenCount || 0) + (a.usageMetadata?.thoughtsTokenCount || 0);
      } else if ((res.status === 429 || res.status >= 500) && x.turn < 6) { queue.push(x); await new Promise((r) => { setTimeout(r, 5000 * x.turn); }); } else stop = `${res.status} ${JSON.stringify(a.error || {}).slice(0, 400)}`;
    }
  };
  await Promise.all(Array.from({ length: 12 }, worker));
  writeFileSync(file, JSON.stringify(heard));
  if (stop) console.log('stopped:', stop);
  const rows = list.filter((x) => `${x.voice}:${x.key}` in heard).map((x) => ({ ...x, heard: heard[`${x.voice}:${x.key}`], score: alike(x.text, heard[`${x.voice}:${x.key}`]) }));
  const poor = rows.filter((r) => r.score < 0.8).sort((a, b) => a.score - b.score);
  console.log(`${rows.length} heard, ${rows.filter((r) => r.score === 1).length} exactly the same, ${poor.length} to look at; tokens ${tokens.in} in, ${tokens.out} out`);
  for (const r of poor) console.log(`${r.score.toFixed(2)} ${r.voice}:${r.key} "${r.text}" -> "${r.heard}"`);
}
if (process.env.LIST) await main();
