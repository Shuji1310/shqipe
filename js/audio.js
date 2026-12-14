// Speech (speechSynthesis with an Albanian voice) and WebAudio sound effects.
import { settings, getFlag, setFlag } from './store.js';

const synth = typeof window !== 'undefined' && 'speechSynthesis' in window ? window.speechSynthesis : null;
let voice = null;
let voicesKnown = false;
const waiters = [];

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
  if (typeof document !== 'undefined') {
    document.documentElement.classList.toggle('no-sq-voice', !voice);
  }
}

if (synth) {
  pickVoice();
  try { synth.addEventListener('voiceschanged', pickVoice); } catch { synth.onvoiceschanged = pickVoice; }
}

/** True when the device has an Albanian voice (sync — voices may still be loading, see voicesReady). */
export function canSpeak() { return !!voice; }

/** Resolves to canSpeak() once the voice list has arrived (or after a short wait). */
export function voicesReady(timeout = 1200) {
  if (!synth) return Promise.resolve(false);
  if (voicesKnown) return Promise.resolve(!!voice);
  return new Promise((resolve) => {
    waiters.push(resolve);
    setTimeout(() => { voicesKnown = true; pickVoice(); resolve(!!voice); }, timeout);
  });
}

/**
 * Say Albanian text. {slow:true} for a slower take; {auto:true} marks speech the learner did
 * not tap for — that one stays silent when sound is switched off.
 */
export function speak(text, { slow = false, auto = false } = {}) {
  if (!synth || !voice || !text) return false;
  const s = settings();
  if (auto && !s.sound) return false;
  try {
    synth.cancel();
    const u = new SpeechSynthesisUtterance(String(text).replace(/___/g, ' '));
    u.voice = voice;
    u.lang = voice.lang || 'sq-AL';
    u.rate = Math.max(0.4, Math.min(1.6, (Number(s.audioSpeed) || 1) * (slow ? 0.6 : 0.95)));
    synth.speak(u);
    return true;
  } catch { return false; }
}

export function stopSpeaking() { try { synth && synth.cancel(); } catch { /* ignore */ } }

/**
 * One-time gentle notice for devices without an Albanian voice.
 * Returns the text the first time (and remembers it), '' afterwards or when a voice exists.
 */
export function voiceNotice() {
  if (voice || getFlag('voiceNotice')) return '';
  setFlag('voiceNotice', true);
  return 'This device has no Albanian voice, so listening tasks become reading tasks. '
    + 'You can add one in your phone settings under Text-to-speech → Albanian.';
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
