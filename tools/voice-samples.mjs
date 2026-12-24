// Makes a few sentences with Google's Gemini voices, to choose one by ear. Run by .github/workflows/voice-samples.yml.
import { mkdirSync, writeFileSync } from 'node:fs';

const MODEL = 'gemini-3.8-flash-tts';
const VOICES = ['Sulafat', 'Aoede', 'Charon', 'Iapetus'];
const TEXTS = ['Mirëdita! Unë jam Shqipe.', 'Dua një kafe me sheqer, ju lutem.', 'Vitin e kaluar kishte shumë borë.', 'Si quhet motra jote?'];
const key = process.env.GEMINI_API_KEY;
if (!key) { console.log('::error::Add the secret GEMINI_API_KEY first.'); process.exit(1); }
mkdirSync('samples', { recursive: true });

async function say(voice, text) {
  for (let turn = 0; turn < 4; turn++) {
    const res = await fetch('https://generativelanguage.googleapis.com/v1beta/interactions', {
      method: 'POST',
      headers: { 'x-goog-api-key': key, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: MODEL,
        input: [{ type: 'user_input', content: [{ type: 'text', text, annotations: [{ type: 'speech_metadata', style: 'a friendly native Albanian teacher from Tirana, standard Albanian, clear and natural, unhurried' }] }] }],
        response_format: { type: 'audio' },
        generation_config: { speech_config: [{ voice }] },
      }),
    });
    if (res.ok) {
      const data = (await res.json()).steps?.filter((s) => s.type === 'model_output').flatMap((s) => s.content).filter((c) => c.type === 'audio').pop()?.data;
      if (data) return Buffer.from(data, 'base64');
      throw new Error('no audio in the answer');
    }
    const why = (await res.json().catch(() => ({}))).error?.message || '';
    if (res.status !== 429 && res.status < 500) throw new Error(`${res.status} ${why.slice(0, 200)}`);
    console.log(`busy (${res.status}), waiting`);
    await new Promise((r) => { setTimeout(r, 20000); });
  }
  throw new Error('still busy: the free limit for now is used up');
}

let made = 0;
for (const [i, text] of TEXTS.entries()) {
  for (const voice of VOICES) {
    try { writeFileSync(`samples/${voice}-${i}.wav`, await say(voice, text)); made += 1; } catch (e) { console.log(`${voice} ${i}: ${e.message}`); }
  }
}
console.log(`${made} of ${VOICES.length * TEXTS.length} samples made`);
process.exit(made ? 0 : 1);
