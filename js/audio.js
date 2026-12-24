// Speech and sound effects.
// Albanian is played from recorded neural-voice clips (audio/a = Aoede, audio/i = Charon, see
// tools/record-gemini.mjs). Text without a clip falls back to the device's own Albanian voice, if any.
import { settings, getFlag, setFlag } from './store.js';
import { audioKey } from './check.js';

const hasDom = typeof window !== 'undefined' && typeof document !== 'undefined';
const synth = hasDom && 'speechSynthesis' in window ? window.speechSynthesis : null;
const AUDIO_BASE = hasDom ? new URL('../audio/', import.meta.url).href : '';
const clips = { a: new Set(), i: new Set() };
let clipsLoaded = false;
let voice = null;
let voicesKnown = false;
let player = null;
const waiters = [];

const clipsReady = hasDom && typeof fetch === 'function'
  ? fetch(AUDIO_BASE + 'index.json').then((r) => (r.ok ? r.json() : {})).then((idx) => {
    for (const v of Object.keys(clips)) for (const k of (idx && idx[v]) || []) clips[v].add(k);
  }).catch(() => {}).then(() => { clipsLoaded = true; syncClass(); })
  : Promise.resolve();

function hasClips() { return clips.a.size > 0; }

function syncClass() {
  if (hasDom && (clipsLoaded || voicesKnown)) document.documentElement.classList.toggle('no-sq-voice', !canSpeak());
}

function pickVoice() {
  if (!synth) return;
  let list = [];
  try { list = synth.getVoices() || []; } catch { list = []; }
  if (list.length) voicesKnown = true;
  const sq = list.filter((v) => String(v.lang || '').toLowerCase().replace('_', '-').startsWith('sq'));
  voice = sq.find((v) => v.localService) || sq[0] || null;
  if (voicesKnown) flushWaiters();
}

function flushWaiters() {
  while (waiters.length) waiters.shift()(!!voice);
  syncClass();
}

if (synth) {
  pickVoice();
  try { synth.addEventListener('voiceschanged', pickVoice); } catch { synth.onvoiceschanged = pickVoice; }
}

/** True when Albanian can be read out: recorded clips are available or the device has a voice. */
export function canSpeak() { return hasClips() || !!voice; }

/** True when the natural recorded voice is available (not just the device voice). */
export function hasRecordedVoice() { return hasClips(); }

/** Resolves to canSpeak() once the clip index and the device voice list have arrived. */
export async function voicesReady(timeout = 1200) {
  await Promise.race([clipsReady, new Promise((r) => setTimeout(r, 4000))]);
  if (hasClips()) return true;
  if (!synth) return false;
  if (voicesKnown) return !!voice;
  return new Promise((resolve) => {
    waiters.push(resolve);
    setTimeout(() => { voicesKnown = true; pickVoice(); resolve(!!voice); }, timeout);
  });
}

/** URL of the recorded clip for a text, or '' when there is none. who: 'a' (female) | 'i' (male). */
export function clipUrl(text, who = 'a') {
  const key = audioKey(text);
  const v = who === 'i' && clips.i.has(key) ? 'i' : 'a';
  return clips[v].has(key) ? `${AUDIO_BASE}${v}/${key}.mp3` : '';
}

/** Every clip URL (for "download all audio"). */
export function allClipUrls() {
  return Object.keys(clips).flatMap((v) => [...clips[v]].map((k) => `${AUDIO_BASE}${v}/${k}.mp3`));
}

/**
 * Say Albanian text. {slow:true} for a slower take; {auto:true} marks speech the learner did
 * not tap for — that one stays silent when sound is switched off. {who:'i'} asks for the male voice.
 * {onFail} is called when the clip cannot be loaded (offline and not saved yet) and no device voice can step in.
 */
export function speak(text, { slow = false, auto = false, who = 'a', onFail = null } = {}) {
  if (!text) return false;
  const s = settings();
  if (auto && !s.sound) return false;
  const speed = Number(s.audioSpeed) || 1;
  const url = clipUrl(text, who);
  if (url) {
    try {
      stopSpeaking();
      if (!player) { player = new Audio(); player.preload = 'auto'; }
      player.src = url;
      player.preservesPitch = true;
      player.playbackRate = Math.max(0.5, Math.min(1.5, speed * (slow ? 0.7 : 1)));
      const p = player.play();
      if (p && p.catch) {
        p.catch((e) => {
          // NotSupportedError: nothing to play. Anything else: paused, replaced or autoplay refused.
          if (!e || e.name !== 'NotSupportedError' || player.src !== url) return;
          if (!sayWithDevice(text, speed, slow) && onFail) onFail();
        });
      }
      return true;
    } catch { /* fall through to the device voice */ }
  }
  return sayWithDevice(text, speed, slow);
}

function sayWithDevice(text, speed, slow) {
  if (!synth || !voice) return false;
  try {
    stopSpeaking();
    const u = new SpeechSynthesisUtterance(String(text).replace(/___/g, ' '));
    u.voice = voice;
    u.lang = voice.lang || 'sq-AL';
    u.rate = Math.max(0.4, Math.min(1.6, speed * (slow ? 0.6 : 0.95)));
    synth.speak(u);
    return true;
  } catch { return false; }
}

export function stopSpeaking() {
  try { if (player && !player.paused) player.pause(); } catch { /* ignore */ }
  try { synth && synth.cancel(); } catch { /* ignore */ }
}

/** True while a clip or the device voice is still talking. */
export function isSpeaking() {
  if (player && !player.paused && !player.ended && !player.error) return true;
  return !!(synth && (synth.speaking || synth.pending));
}

/**
 * One-time gentle notice for devices that cannot read Albanian out at all.
 * Returns the text the first time (and remembers it), '' afterwards or when speech works.
 */
export function voiceNotice() {
  if (canSpeak() || getFlag('voiceNotice')) return '';
  setFlag('voiceNotice', true);
  return 'Audio could not be loaded, so listening tasks become reading tasks. '
    + 'Open the app once with internet to get the voice.';
}

// ---------- sound effects ----------
let ctx = null;
function audioCtx() {
  if (typeof window === 'undefined') return null;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return null;
  try {
    if (!ctx) ctx = new AC();
    if (ctx.state === 'suspended') ctx.resume();
    return ctx;
  } catch { return null; }
}

function tone(freq, start, dur, { type = 'sine', gain = 0.16, to = null } = {}) {
  const ac = audioCtx();
  if (!ac) return;
  const t0 = ac.currentTime + start;
  const osc = ac.createOscillator();
  const g = ac.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t0);
  if (to) osc.frequency.exponentialRampToValueAtTime(to, t0 + dur);
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(gain, t0 + 0.012);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  osc.connect(g).connect(ac.destination);
  osc.start(t0);
  osc.stop(t0 + dur + 0.03);
}

const on = () => !!settings().sound;

export const sfx = {
  correct() { if (!on()) return; tone(659.25, 0, 0.12, { type: 'triangle' }); tone(987.77, 0.09, 0.22, { type: 'triangle' }); },
  wrong() { if (!on()) return; tone(220, 0, 0.16, { type: 'sawtooth', gain: 0.08, to: 165 }); tone(155.56, 0.12, 0.26, { type: 'sawtooth', gain: 0.08, to: 110 }); },
  tap() { if (!on()) return; tone(520, 0, 0.05, { type: 'sine', gain: 0.07, to: 420 }); },
  finish() {
    if (!on()) return;
    [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => tone(f, i * 0.11, 0.2, { type: 'triangle' }));
    tone(1318.5, 0.46, 0.5, { type: 'triangle', gain: 0.12 });
  },
};
