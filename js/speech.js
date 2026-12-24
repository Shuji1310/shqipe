// Listening to the learner: a thin layer over the browser's speech recognition (Chrome / Android).
import { getFlag, setFlag } from './store.js';
import { android, listenAndroid } from './native.js';

const Recognition = typeof window !== 'undefined' ? window.SpeechRecognition || window.webkitSpeechRecognition : null;
const isIOS = typeof navigator !== 'undefined' && (/iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1));

const hasRecogniser = () => (android ? android.canListen() : !!Recognition && !isIOS);

// "Albanian is not supported" can change with an update of the phone: believe it for a week only.
const REFUSED_FOR = 7 * 86400000;
const refused = () => {
  const at = getFlag('noAlbanianSpeech'); // older versions saved true, without a date: ask the phone again
  return typeof at === 'number' && Date.now() - at < REFUSED_FOR;
};

/** Can this device check spoken Albanian? (iPhones have a recogniser, but not for Albanian.) */
export function canRecognise() { return hasRecogniser() && !refused(); }

/** The phone has refused Albanian before: retrySpeech() gives it another chance. */
export function speechRefused() { return hasRecogniser() && refused(); }
export function retrySpeech() { setFlag('noAlbanianSpeech', 0); }

export const SPEECH_ERRORS = {
  blocked: 'The microphone is blocked. Allow it for Shqipe in your phone settings, then try again.',
  offline: 'Speaking needs internet. Check your connection or skip this one.',
  silence: 'I did not hear anything. Tap the microphone and speak up.',
  unsupported: 'This phone cannot check spoken Albanian.',
  notReady: 'Your phone has not downloaded Albanian speech yet. Try again later or skip this one.',
  other: 'That did not work. Tap the microphone to try again.',
};
const KIND = {
  'not-allowed': 'blocked', 'service-not-allowed': 'blocked', 'audio-capture': 'blocked', network: 'offline',
  'no-speech': 'silence', 'language-not-supported': 'unsupported', 'language-unavailable': 'notReady',
};

const kindOf = (name) => {
  const kind = KIND[name] || 'other';
  if (kind === 'unsupported') setFlag('noAlbanianSpeech', Date.now());
  return kind;
};

/**
 * Listen once. onResult(transcripts) fires at most once with every guess the recogniser has;
 * otherwise onError(kind) — a key of SPEECH_ERRORS. -> stop(), which cancels silently.
 */
export function listenOnce({ onStart, onResult, onError }) {
  if (android) return listenAndroid({ onStart, onResult, onError: (name) => onError(kindOf(name)) });
  if (!Recognition) { onError('unsupported'); return () => {}; }
  let done = false;
  let rec = null;
  let guard = null;
  const end = (fn, arg) => { if (done) return; done = true; clearTimeout(guard); if (fn) fn(arg); };
  try {
    rec = new Recognition();
    rec.lang = 'sq-AL';
    rec.maxAlternatives = 5;
    rec.interimResults = false;
    rec.continuous = false;
    rec.onstart = () => { if (!done && onStart) onStart(); };
    rec.onresult = (e) => {
      const guesses = [];
      let joined = '';
      for (const r of e.results) {
        joined += ` ${r[0].transcript}`;
        for (const a of r) guesses.push(a.transcript);
      }
      end(onResult, [joined.trim(), ...guesses].filter(Boolean));
    };
    rec.onerror = (e) => end(onError, kindOf(e.error));
    rec.onend = () => end(onError, 'silence');
    rec.start();
    guard = setTimeout(() => { end(onError, 'silence'); try { rec.abort(); } catch { /* gone */ } }, 15000);
  } catch { end(onError, 'other'); }
  return () => { end(null); try { rec && rec.abort(); } catch { /* gone */ } };
}
