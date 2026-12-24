// Decides whether a streak reminder is due and what it says. Classic script on purpose: the
// service worker (importScripts), the page (<script>) and tools/test-core.mjs all share it.
(function (root) {
  const pad = (n) => String(n).padStart(2, '0');
  const dayKey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const FROM = 10; // never wake anybody up:
  const TO = 22;   // reminders only between 10:00 and 22:00
  const EARLIEST = 7; // the first hour that can be chosen for a push

  /** Practised today? "Tomorrow" counts too: after a flight west the date can go back a day. */
  function practised(state, now) {
    const next = new Date(now);
    next.setDate(next.getDate() + 1);
    return !!state.last && (state.last === dayKey(now) || state.last === dayKey(next));
  }

  function message(state, now) {
    const before = new Date(now);
    before.setDate(before.getDate() - 1);
    const n = Number(state.streak) || 0;
    if (n > 0 && state.last === dayKey(before)) {
      return { title: `🔥 Keep your ${n}-day streak`, body: 'You have not practised today. One short lesson is enough.' };
    }
    return { title: '🦅 Time for a little Albanian', body: 'Five minutes today starts a new streak.' };
  }

  /**
   * A push arrived at the time the learner chose. -> the reminder, or null when today is done
   * (or reminders are off here): the service worker then only clears the push away.
   * A phone that was offline gets the push late: after midnight it is no longer about today.
   */
  function decidePush(state, now) {
    if (!state || !state.on || practised(state, now) || now.getHours() < EARLIEST) return null;
    return message(state, now);
  }

  /** state = { on, streak, last:'YYYY-MM-DD', notified:'YYYY-MM-DD' } -> { title, body } or null */
  function decide(state, now) {
    if (!state || !state.on) return null;
    if (state.pushed && now.getTime() - state.pushed < 3 * 86400000) return null; // pushes work: leave it to them
    const today = dayKey(now);
    if (practised(state, now) || state.notified === today) return null;
    if (now.getHours() < FROM || now.getHours() >= TO) return null;
    return message(state, now);
  }

  root.ShqipeReminder = { decide, decidePush, message, dayKey, TAG: 'streak-reminder', CACHE: 'shqipe-reminder', KEY: 'reminder-state.json' };
}(typeof self !== 'undefined' ? self : globalThis));
