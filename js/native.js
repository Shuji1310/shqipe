// Bridge to the Android app (android/…/MainActivity.java). On the website `android` is null and
// nothing here is used.
export const android = (typeof window !== 'undefined' && window.ShqipeAndroid) || null;

const waiting = new Map(); // event type -> callback
if (android) {
  window.addEventListener('shqipe-android', (e) => {
    const { type, value } = e.detail || {};
    const fn = waiting.get(type);
    if (fn) fn(value);
  });
}
/** One listener per event type; null removes it. */
export function onAndroid(type, fn) { if (fn) waiting.set(type, fn); else waiting.delete(type); }

/** Ask a question the app answers with one event. */
function ask(type, start) {
  return new Promise((resolve) => { onAndroid(type, (v) => { onAndroid(type, null); resolve(v); }); start(); });
}
export const askNotify = () => ask('notify', () => android.askNotify());
export const saveFile = (name, text) => ask('saved', () => android.saveFile(name, text));

/** Same contract as listenOnce in speech.js; error names are the browser's. */
export function listenAndroid({ onStart, onResult, onError }) {
  let timer = null;
  const end = (fn, arg) => {
    clearTimeout(timer);
    for (const t of ['speech-start', 'speech', 'speech-error']) onAndroid(t, null);
    if (fn) fn(arg);
  };
  onAndroid('speech-start', () => {
    timer = setTimeout(() => { android.cancelListening(); end(onError, 'no-speech'); }, 15000);
    if (onStart) onStart();
  });
  onAndroid('speech', (list) => (list && list.length ? end(onResult, list) : end(onError, 'no-speech')));
  onAndroid('speech-error', (name) => end(onError, name));
  android.startListening();
  return () => { end(null); android.cancelListening(); };
}
