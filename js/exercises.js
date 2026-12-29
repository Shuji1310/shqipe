// The 8 exercise types, the feedback sheet and the session runner.
import { h, clear, append, mascot, speakerButton, confirmDialog, mdEl, sheetOpen, toast } from './ui.js';
import { canSpeak, speak, stopSpeaking, sfx } from './audio.js';
import { listenOnce, SPEECH_ERRORS } from './speech.js';
import { judge, sentenceWords } from './speech-match.js';
import { getFlag, setFlag } from './store.js';
import { android } from './native.js';
import { cardFor } from './cards.js';
import { isCard } from './steps.js';
import { noteUsed } from './recent.js';
import { checkExercise, listenFallback, englishPool, albanianText, bankTokens, seededShuffle, glossOf, wordSound } from './check.js';

const PRAISE = [['Saktë!', 'Correct'], ['Bravo!', 'Well done'], ['Shumë mirë!', 'Very good'], ['Të lumtë!', 'Good for you']];
let praiseTurn = 0;

const KICKER = {
  mcq: 'Choose the right answer',
  fill: 'Fill the gap',
  truefalse: 'True or false?',
  match: 'Match the pairs',
  listen: 'Type what you hear',
  speak: 'Say this out loud',
};

function kickerFor(ex) {
  if (ex.type === 'bank') return ex.direction === 'en2sq' ? 'Build it in Albanian' : 'Build it in English';
  if (ex.type === 'type') return ex.direction === 'en2sq' ? 'Write this in Albanian' : 'Write this in English';
  return KICKER[ex.type] || 'Answer';
}

// ---------- shared bits ----------
function letterKeys(input, onInput) {
  return h('div', { class: 'letter-keys', role: 'group', 'aria-label': 'Albanian letters' },
    ['ë', 'ç', 'Ë', 'Ç'].map((ch) => h('button', {
      type: 'button', class: 'key', 'aria-label': `Insert ${ch}`,
      // keep the keyboard open: do not let the button steal focus
      onpointerdown: (e) => e.preventDefault(),
      onclick: () => {
        if (input.disabled) return;
        const start = input.selectionStart ?? input.value.length;
        const end = input.selectionEnd ?? input.value.length;
        input.value = input.value.slice(0, start) + ch + input.value.slice(end);
        input.focus();
        try { input.setSelectionRange(start + 1, start + 1); } catch { /* ignore */ }
        onInput();
      },
    }, ch)));
}

function textAnswer({ lang, placeholder, withKeys, setReady, submit }) {
  const input = h('input', {
    type: 'text', class: 'answer-input', lang, placeholder,
    autocomplete: 'off', autocapitalize: 'off', autocorrect: 'off', spellcheck: 'false',
    enterkeyhint: 'done', inputmode: 'text', 'aria-label': placeholder,
  });
  const onInput = () => setReady(input.value.trim().length > 0);
  input.addEventListener('input', onInput);
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); if (input.value.trim()) submit(); }
  });
  const el = h('div', { class: 'answer-box' }, input, withKeys ? letterKeys(input, onInput) : null);
  return { el, input, get: () => input.value, lock: () => { input.disabled = true; input.blur(); } };
}

function optionList(options, { cls, onPick }) {
  let chosen = -1;
  const buttons = options.map((text, i) => h('button', {
    type: 'button', class: cls, role: 'radio', 'aria-checked': 'false',
    onclick: () => {
      if (group.classList.contains('locked')) return;
      chosen = i;
      buttons.forEach((b, j) => { b.classList.toggle('selected', j === i); b.setAttribute('aria-checked', String(j === i)); });
      sfx.tap();
      onPick(i);
    },
  }, cls === 'option' ? h('span', { class: 'option-key', 'aria-hidden': 'true' }, String.fromCharCode(65 + i)) : null, h('span', { class: 'option-text' }, text)));
  const group = h('div', { class: `${cls}s`, role: 'radiogroup' }, buttons);
  return {
    el: group,
    get: () => chosen,
    lock(correctIndex) {
      group.classList.add('locked');
      buttons.forEach((b, j) => {
        b.disabled = true;
        if (j === correctIndex) b.classList.add('is-correct');
        else if (j === chosen) b.classList.add('is-wrong');
      });
    },
  };
}

// ---------- tap-a-word hints ----------
let hintsOn = true;
/** Lessons and review show word hints; checkpoints switch them off. */
export function setHints(on) { hintsOn = !!on; }

/** Albanian text where every word the course has taught can be tapped for its meaning and its sound. */
function hintText(text) {
  // A single word on its own IS the question: its meaning would give the answer away.
  if (!hintsOn || !/\S\s+\S/.test(String(text).trim())) return [String(text)];
  return String(text).split(/(\s+)/).map((part) => {
    if (!part.trim()) return part;
    const g = glossOf(part);
    if (!g) return part;
    return h('button', {
      type: 'button', class: 'hint-word', 'aria-label': `${part}: meaning`,
      onclick: (ev) => { ev.stopPropagation(); speak(wordSound(part), { auto: true }); toast(g.exact ? `${g.base} = ${g.en}` : `from “${g.base}” = ${g.en}`, { ms: 3200 }); },
    }, part);
  });
}

// ---------- the 8 types: each returns { get(), lock(result), auto?:true, focus?(), destroy?() } ----------
const TYPES = {
  mcq(ex, body, api) {
    body.append(h('h2', { class: 'ex-prompt' }, ex.prompt));
    if (ex.sq) {
      body.append(h('div', { class: 'sq-card' }, speakerButton(ex.sq, { size: 'md' }), h('span', { class: 'sq-big', lang: 'sq' }, hintText(ex.sq))));
      api.autoSpeak(ex.sq);
    }
    const list = optionList(ex.options || [], { cls: 'option', onPick: () => api.setReady(true) });
    body.append(list.el);
    return { get: list.get, lock: () => list.lock(ex.answer) };
  },

  fill(ex, body, api) {
    const [before, after = ''] = String(ex.sentence || '').split('___');
    const gap = h('span', { class: 'gap', 'aria-label': 'gap' }, ' ');
    body.append(h('div', { class: 'fill-card' },
      h('p', { class: 'fill-sentence', lang: 'sq' }, hintText(before), gap, hintText(after)),
      ex.en ? h('p', { class: 'fill-en' }, ex.en) : null));
    const list = optionList(ex.options || [], {
      cls: 'chip',
      onPick: (i) => { gap.textContent = ex.options[i]; gap.classList.add('filled'); api.setReady(true); },
    });
    body.append(list.el);
    return {
      get: list.get,
      lock: (res) => {
        list.lock(ex.answer);
        gap.textContent = ex.options[ex.answer];
        gap.classList.add('filled', res.correct ? 'is-correct' : 'is-fixed');
      },
    };
  },

  truefalse(ex, body, api) {
    body.append(h('div', { class: 'statement-card' }, mdEl(ex.statement, 'statement')));
    let given = null;
    const mk = (val, label, icon) => h('button', {
      type: 'button', class: `tf-btn tf-${val}`,
      onclick: () => { if (given !== null) return; given = val; btns[val ? 0 : 1].classList.add('selected'); api.submit(); },
    }, h('span', { class: 'tf-icon', 'aria-hidden': 'true' }, icon), label);
    const btns = [mk(true, 'True', '✓'), mk(false, 'False', '✗')];
    body.append(h('div', { class: 'tf-row' }, btns));
    return {
      auto: true,
      get: () => given,
      lock: () => btns.forEach((b, i) => {
        b.disabled = true;
        const val = i === 0;
        if (val === !!ex.answer) b.classList.add('is-correct');
        else if (val === given) b.classList.add('is-wrong');
      }),
    };
  },

  // Say the sentence. Only ever passed or skipped: the recogniser is not good enough to mark
  // somebody wrong, so a sentence that will not work costs nothing.
  speak(ex, body, api) {
    let stop = null;
    let tries = 0;
    let result = { ok: false, heard: '' };
    const shown = String(ex.sq).split(/(\s+)/);
    const isWord = (p) => sentenceWords(p).length > 0;
    const spans = shown.map((p) => (isWord(p) ? h('span', { class: 'say-word' }, p) : p));
    const words = spans.filter((s) => typeof s !== 'string');
    const status = h('p', { class: 'say-status', role: 'status', 'aria-live': 'polite' }, 'Tap the microphone and read the sentence.');
    const heard = h('p', { class: 'say-heard', lang: 'sq' });
    const mic = h('button', { type: 'button', class: 'mic', 'aria-label': 'Speak', onclick: () => (stop ? cancel() : start()) }, h('span', { 'aria-hidden': 'true' }, '🎤'));
    const skip = h('button', { type: 'button', class: 'btn btn-ghost btn-wide say-skip', onclick: () => { cancel(); api.skip(ex.skipOne ? 'one' : 'all'); } }, ex.skipOne ? 'Skip this one' : 'I can’t speak now');
    const move = h('button', { type: 'button', class: 'btn btn-ghost btn-wide say-skip', hidden: true, onclick: () => { cancel(); api.skip('one'); } }, 'Move on, no points lost');

    function idle(text) { stop = null; mic.classList.remove('is-on'); mic.setAttribute('aria-label', 'Speak'); status.textContent = text; }
    function cancel() { if (stop) stop(); if (stop) idle('Tap the microphone and read the sentence.'); }
    function failed(text) {
      idle(text);
      tries += 1;
      if (tries >= 3) { move.hidden = false; if (ex.skipOne) skip.hidden = true; }
    }
    function start() {
      stopSpeaking(); // the phone must not hear itself
      words.forEach((w) => w.classList.remove('is-hit', 'is-miss'));
      heard.textContent = '';
      mic.classList.add('is-on');
      mic.setAttribute('aria-label', 'Stop listening');
      status.textContent = 'Getting ready…';
      stop = listenOnce({
        onStart: () => { status.textContent = 'Listening… speak now'; },
        onError: (kind) => failed(SPEECH_ERRORS[kind] || SPEECH_ERRORS.other),
        onResult: (guesses) => {
          const j = judge(ex.sq, guesses);
          words.forEach((w, i) => w.classList.add(j.hits[i] ? 'is-hit' : 'is-miss'));
          heard.textContent = j.heard ? `I heard: “${j.heard}”` : '';
          if (j.ok) { result = { ok: true, heard: j.heard }; idle('Got it!'); api.submit(); return; }
          sfx.wrong();
          failed('Not quite. Listen once more, then say the red words clearly.');
        },
      });
    }

    append(body, [
      h('div', { class: 'say-card' }, h('p', { class: 'say-text', lang: 'sq' }, spans), h('p', { class: 'fill-en' }, ex.en)),
      h('div', { class: 'say-help' },
        h('span', { class: 'say-help-label' }, 'Need help? Hear it first'),
        speakerButton(() => { cancel(); return ex.sq; }, { size: 'md', label: 'Hear the sentence' }),
        speakerButton(() => { cancel(); return ex.sq; }, { slow: true, size: 'md' })),
      h('div', { class: 'say-mic' }, mic, status, heard),
      move, skip,
      getFlag('speechNote') ? null : h('p', { class: 'say-note' }, android
        ? 'Your phone’s own speech service (usually Google) turns your voice into text, over the internet if needed. Shqipe does not record or keep it.'
        : 'To check your speech, your browser sends the recording to its speech service (Google, in Chrome). Shqipe does not keep it.')]);
    setFlag('speechNote', true);
    return { auto: true, get: () => result, lock: () => { mic.disabled = true; skip.hidden = true; move.hidden = true; }, destroy: cancel };
  },

  bank(ex, body, api) {
    const toSq = ex.direction === 'en2sq';
    body.append(h('div', { class: 'prompt-row' },
      !toSq ? speakerButton(ex.prompt, { size: 'md' }) : null,
      h('h2', { class: 'ex-prompt', lang: toSq ? 'en' : 'sq' }, toSq ? ex.prompt : hintText(ex.prompt))));
    if (!toSq && !ex.fromListen) api.autoSpeak(ex.prompt);

    const tokens = bankTokens(ex, api.salt);
    const picked = [];
    let locked = false;
    const line = h('div', { class: 'bank-line', lang: toSq ? 'sq' : 'en', 'aria-label': 'Your answer', role: 'group' });
    const pool = h('div', { class: 'bank-pool', lang: toSq ? 'sq' : 'en', 'aria-label': 'Word bank', role: 'group' });
    const hint = h('span', { class: 'bank-hint' }, 'Tap the words');
    const poolBtn = new Map();

    const redraw = () => {
      clear(line);
      if (!picked.length) line.append(hint);
      for (const t of picked) {
        line.append(h('button', {
          type: 'button', class: 'token in-line', disabled: locked, 'aria-label': `Remove ${t.text}`,
          onclick: () => { if (locked) return; picked.splice(picked.indexOf(t), 1); poolBtn.get(t.id).classList.remove('used'); poolBtn.get(t.id).disabled = false; sfx.tap(); redraw(); },
        }, t.text));
      }
      api.setReady(picked.length > 0);
    };
    for (const t of tokens) {
      const b = h('button', {
        type: 'button', class: 'token',
        onclick: () => { if (locked || picked.includes(t)) return; picked.push(t); b.classList.add('used'); b.disabled = true; if (!toSq || !speak(wordSound(t.text), { auto: true })) sfx.tap(); redraw(); },
      }, t.text);
      poolBtn.set(t.id, b);
      pool.append(b);
    }
    body.append(line, pool);
    redraw();
    return {
      get: () => picked.map((t) => t.text),
      lock: (res) => { locked = true; line.classList.add(res.correct ? 'is-correct' : 'is-wrong'); pool.classList.add('locked'); redraw(); for (const b of poolBtn.values()) b.disabled = true; },
    };
  },

  type(ex, body, api) {
    const toSq = ex.direction === 'en2sq';
    body.append(h('div', { class: 'prompt-row' },
      !toSq ? speakerButton(ex.prompt, { size: 'md' }) : null,
      h('h2', { class: 'ex-prompt', lang: toSq ? 'en' : 'sq' }, toSq ? ex.prompt : hintText(ex.prompt))));
    if (!toSq && !ex.fromListen) api.autoSpeak(ex.prompt);
    const box = textAnswer({
      lang: toSq ? 'sq' : 'en', placeholder: toSq ? 'Type in Albanian' : 'Type in English',
      withKeys: toSq, setReady: api.setReady, submit: api.submit,
    });
    body.append(box.el);
    if (toSq) body.append(h('p', { class: 'ex-note' }, 'No ë or ç on your keyboard? Use the keys above — or leave them out, we will remind you.'));
    return { get: box.get, lock: (res) => { box.lock(); box.input.classList.add(res.correct ? 'is-correct' : 'is-wrong'); }, focus: () => box.input.focus({ preventScroll: true }) };
  },

  listen(ex, body, api) {
    body.append(h('div', { class: 'listen-row' },
      speakerButton(ex.sq, { size: 'lg', label: 'Play the sentence', onFail: api.cannotHear }),
      speakerButton(ex.sq, { slow: true, size: 'md', onFail: api.cannotHear })));
    api.autoSpeak(ex.sq, true);
    const box = textAnswer({ lang: 'sq', placeholder: 'Type what you hear', withKeys: true, setReady: api.setReady, submit: api.submit });
    body.append(box.el);
    return { get: box.get, lock: (res) => { box.lock(); box.input.classList.add(res.correct ? 'is-correct' : 'is-wrong'); } };
  },

  match(ex, body, api) {
    const pairs = (ex.pairs || []).map((p, i) => ({ ...p, i }));
    const seed = pairs.map((p) => p.sq).join('|') + api.salt;
    const left = seededShuffle(pairs, `${seed}L`);
    let right = seededShuffle(pairs, `${seed}R`);
    if (pairs.length > 1 && right.every((p, i) => p.i === left[i].i)) right = right.slice(1).concat(right[0]);
    let wrong = 0, done = 0, selL = null, selR = null, busy = false;

    const mk = (p, side) => {
      const b = h('button', {
        type: 'button', class: `match-card match-${side}`, lang: side === 'sq' ? 'sq' : 'en',
        onclick: () => {
          if (busy || b.disabled) return;
          sfx.tap();
          if (side === 'sq') { if (selL) selL.b.classList.remove('selected'); selL = selL && selL.b === b ? null : { p, b }; if (selL) speak(p.sq, { auto: true }); }
          else { if (selR) selR.b.classList.remove('selected'); selR = selR && selR.b === b ? null : { p, b }; }
          if (side === 'sq' ? selL : selR) b.classList.add('selected');
          if (!selL || !selR) return;
          const a = selL, c = selR;
          selL = selR = null;
          if (a.p.i === c.p.i) {
            for (const x of [a.b, c.b]) { x.classList.remove('selected'); x.classList.add('matched'); x.disabled = true; }
            sfx.correct();
            if (++done === pairs.length) setTimeout(() => api.submit(), 450);
          } else {
            wrong++;
            busy = true;
            sfx.wrong();
            for (const x of [a.b, c.b]) { x.classList.remove('selected'); x.classList.add('shake', 'is-wrong'); }
            setTimeout(() => { for (const x of [a.b, c.b]) x.classList.remove('shake', 'is-wrong'); busy = false; }, 480);
          }
        },
      }, p[side]);
      return b;
    };
    body.append(h('div', { class: 'match-grid' },
      h('div', { class: 'match-col' }, left.map((p) => mk(p, 'sq'))),
      h('div', { class: 'match-col' }, right.map((p) => mk(p, 'en')))));
    return { auto: true, quiet: true, get: () => ({ wrong }), lock: () => {} };
  },
};

// ---------- feedback sheet ----------
let fbCount = 0;

function feedbackSheet(ex, original, result, onContinue, heard) {
  const good = result.correct;
  const [word, gloss] = PRAISE[praiseTurn++ % PRAISE.length];
  const sq = albanianText(original.type === 'listen' ? original : ex);
  const showAnswer = !good && ex.type !== 'match';
  const lines = [];
  if (good && result.almost) lines.push(h('p', { class: 'fb-almost' }, result.almost));
  if (showAnswer) {
    lines.push(h('div', { class: 'fb-answer' },
      h('span', { class: 'fb-label' }, 'Correct answer'),
      h('span', { class: 'fb-correct' }, result.answer)));
  }
  if (ex.type === 'match') {
    lines.push(h('p', { class: 'fb-explain' }, good
      ? (result.given ? `All matched, with ${result.given}.` : 'All matched at the first try.')
      : `All matched, but with ${result.given}. You will see these words again in Practice.`));
  }
  if (original.type === 'listen' && original.en) lines.push(h('p', { class: 'fb-gloss' }, `“${original.sq}” means “${original.en}”`));
  if (ex.type === 'speak') lines.push(h('p', { class: 'fb-gloss' }, `“${ex.sq}” means “${ex.en}”`));
  if (ex.explain) lines.push(mdEl(ex.explain, 'fb-explain'));

  const btn = h('button', { type: 'button', class: 'btn btn-wide fb-continue', onclick: () => onContinue() }, 'Continue');
  // Title and explanation are the dialog's name and description, so a screen reader reads
  // the correct answer and the reason when the sheet opens — not just "Continue".
  const id = `fb-${++fbCount}`;
  const el = h('div', { class: `fb ${good ? 'fb-good' : 'fb-bad'}`, role: 'alertdialog', 'aria-labelledby': `${id}-title`, 'aria-describedby': `${id}-sub ${id}-lines` },
    h('div', { class: 'fb-inner' },
      h('div', { class: 'fb-head' },
        h('span', { class: 'fb-mascot', 'aria-hidden': 'true' }, mascot(good ? 'happy' : 'sad', 56)),
        h('div', { class: 'fb-titles' },
          h('strong', { class: 'fb-title', id: `${id}-title`, lang: good ? 'sq' : null }, good ? word : 'Not quite'),
          h('span', { class: 'fb-sub', id: `${id}-sub` }, good ? gloss : 'Here is why:')),
        sq ? speakerButton(sq, { size: 'sm', label: 'Listen to the Albanian' }) : null),
      h('div', { class: 'fb-lines', id: `${id}-lines` }, lines),
      btn));
  // Hear the right Albanian after the answer (after the ding; silent when sound is off), unless it was just read out.
  if (sq && !heard) setTimeout(() => { if (el.isConnected) speak(sq, { auto: true }); }, 700);
  return { el, btn };
}

/**
 * Render one exercise into container.
 *   onCheck(result)   fires the moment the answer is checked
 *   onAnswer(result)  fires when the learner presses Continue on the feedback sheet
 * result = { correct, almost?, given, answer, exercise }
 * Other options: salt (changes shuffles on a retry), retry (shows a "once more" badge),
 * pool (English words used as distractors when a listen exercise has to become a word bank).
 * Returns { el, destroy() }.
 */
export function renderExercise(container, exercise, { onAnswer, onCheck, onSkip, salt = '', retry = false, pool = [] } = {}) {
  let ex = exercise && exercise.type === 'listen' && !canSpeak() ? listenFallback(exercise, pool) : exercise;
  clear(container);
  if (!ex || !TYPES[ex.type]) {
    // Unknown exercise: never block a session on bad data.
    queueMicrotask(() => onAnswer && onAnswer({ correct: true, given: '', answer: '', exercise, skipped: true }));
    return { el: null, destroy() {} };
  }

  let checked = false;
  let destroyed = false;
  let fb = null;
  let speakTimer = null;
  let readOut = ''; // the Albanian this exercise has already read out by itself
  const checkBtn = h('button', { type: 'button', class: 'btn btn-primary btn-wide', disabled: true, onclick: () => submit() }, 'Check');
  const body = h('div', { class: 'ex-body' });
  const foot = h('div', { class: 'ex-foot' }, checkBtn);
  const root = h('div', null, body, foot);

  const api = {
    salt: String(salt),
    setReady: (ok) => { if (!checked) checkBtn.disabled = !ok; },
    submit: () => submit(),
    skip: (scope) => { if (!checked && !destroyed && onSkip) onSkip(scope); },
    autoSpeak: (text, always = false) => {
      clearTimeout(speakTimer);
      readOut = text;
      speakTimer = setTimeout(() => speak(text, { auto: !always, onFail: always ? api.cannotHear : null }), 350);
    },
    // Offline and this clip was never saved: a listening task becomes a reading task.
    cannotHear: () => {
      if (checked || destroyed || ex.type !== 'listen') return;
      ex = listenFallback(exercise, pool);
      build();
      toast('This sound is not on your phone yet, so read it instead.', { ms: 4000 });
    },
  };
  let ctl = null;
  function build() {
    root.className = `ex ex-${ex.type}`;
    checkBtn.disabled = true;
    append(clear(body), h('p', { class: 'ex-kicker' }, kickerFor(ex), retry ? h('span', { class: 'retry-badge' }, 'once more') : null));
    ctl = TYPES[ex.type](ex, body, api);
    foot.classList.toggle('is-hidden', !!ctl.auto);
  }
  build();
  container.append(root);

  // Enter continues after an answer — but not when it belongs to something else: a sheet
  // on top (rule, quit dialog) or a focused control such as Quit, Rule or a speaker button.
  const onKey = (e) => {
    if (e.key !== 'Enter' || !fb || e.repeat || sheetOpen()) return;
    const control = e.target instanceof Element ? e.target.closest('button, a[href], input, select, textarea, summary, [role="button"]') : null;
    if (control && control !== fb.btn) return;
    e.preventDefault();
    finish();
  };
  let result = null;

  function submit() {
    if (checked || destroyed) return; // a match exercise submits on a timer: the screen may be gone by then
    checked = true;
    clearTimeout(speakTimer);
    result = { ...checkExercise(ex, ctl.get()), exercise };
    ctl.lock(result);
    checkBtn.disabled = true;
    foot.classList.add('is-hidden');
    if (!(ctl.quiet && result.correct)) (result.correct ? sfx.correct : sfx.wrong)();
    if (!result.correct) body.classList.add('shake-once');
    noteUsed(exercise);
    const said = ex.type === 'speak' ? result.correct : !!readOut && readOut === albanianText(exercise.type === 'listen' ? exercise : ex);
    fb = feedbackSheet(ex, exercise, result, finish, said);
    root.append(fb.el);
    requestAnimationFrame(() => {
      body.style.paddingBottom = `${fb.el.offsetHeight + 16}px`;
      fb.el.classList.add('open');
      fb.btn.focus({ preventScroll: true });
    });
    // Enter on a still-focused input should continue too (after this keypress has finished)
    setTimeout(() => { if (!finished) document.addEventListener('keydown', onKey); }, 0);
    if (onCheck) onCheck(result);
  }

  let finished = false;
  function finish() {
    if (finished) return;
    finished = true;
    document.removeEventListener('keydown', onKey);
    if (onAnswer) onAnswer(result);
  }

  if (ctl.focus && window.matchMedia && window.matchMedia('(hover: hover) and (pointer: fine)').matches) ctl.focus();

  return {
    el: root,
    destroy() {
      clearTimeout(speakTimer);
      document.removeEventListener('keydown', onKey);
      destroyed = true;
      finished = true;
      if (ctl.destroy) ctl.destroy();
      root.remove();
    },
  };
}

/** A teaching card between the exercises: read it, then go on. Same shape as renderExercise. */
function renderCard(container, step, onNext) {
  const { el, label } = cardFor(step);
  const root = h('div', { class: `ex ex-card ex-card-${step.type}` },
    h('div', { class: 'ex-body' }, el),
    h('div', { class: 'ex-foot' }, h('button', { type: 'button', class: 'btn btn-primary btn-wide card-next', onclick: () => { sfx.tap(); onNext(); } }, label)));
  clear(container).append(root);
  return { el: root, destroy() { root.remove(); } };
}

/**
 * Run a queue of exercises with a progress bar. Wrong ones come back once at the end.
 * The list may hold teaching cards (js/steps.js): they are shown in between and do not count.
 *   title        shown to screen readers and in the quit dialog
 *   onFinish({correct, total, mistakes})   correct = right at the first try;
 *                                          mistakes = [{exercise, given, answer, index}]
 *   onQuit()     called after the learner confirmed ✕ (default: history.back())
 *   onProgress({done, total, correct, last})  after every answer (optional)
 *   headerExtra  Node(s) placed at the right of the progress bar (e.g. the 📖 Rule button)
 *   confirmQuit  false to leave without asking
 * Returns { el, destroy(), canLeave() }. canLeave() is for the router's back-button guard:
 * true when nothing would be lost, else a Promise<boolean> of the same "Leave now?" dialog as ✕.
 */
export function runSession(container, exercises, { title = 'Lesson', onFinish, onQuit, onProgress, headerExtra = null, confirmQuit = true } = {}) {
  const list = (exercises || []).filter((e) => e && e.type);
  const queue = list.map((exercise, index) => ({ exercise, index, retry: false }));
  const mistakes = [];
  const real = list.filter((e) => !isCard(e));
  const pool = englishPool(real);
  let total = real.length; // skipped speaking exercises do not count
  let pos = 0, answered = 0, correct = 0, combo = 0, current = null, dead = false, over = false, asking = null;

  const nothingToLose = () => dead || over || !confirmQuit || answered === 0;
  function askLeave() {
    if (nothingToLose()) return true;
    if (!asking) {
      asking = confirmDialog({
        title: 'Leave now?', text: 'Your progress in this round will be lost.', yes: 'Leave', no: 'Keep going', danger: true, mood: 'sad',
      }).finally(() => { asking = null; });
    }
    return asking;
  }

  const fill = h('div', { class: 'progress-fill' });
  const bar = h('div', { class: 'progress', role: 'progressbar', 'aria-label': `${title} progress`, 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': '0' }, fill);
  const comboEl = h('div', { class: 'combo', 'aria-live': 'polite' });
  const stage = h('div', { class: 'session-stage' });
  const quitBtn = h('button', {
    type: 'button', class: 'icon-btn', 'aria-label': 'Quit',
    onclick: async () => {
      const sure = await askLeave();
      if (!sure || dead) return;
      api.destroy();
      if (onQuit) onQuit(); else history.back();
    },
  }, '✕');
  const root = h('div', { class: 'session' },
    h('header', { class: 'session-head' }, quitBtn, bar, append(h('div', { class: 'session-extra' }), headerExtra)),
    comboEl, stage);
  clear(container);
  container.append(root);

  function setProgress() {
    const pct = queue.length ? Math.round((pos / queue.length) * 100) : 100;
    fill.style.width = `${pct}%`;
    bar.setAttribute('aria-valuenow', String(pct));
  }

  function next() {
    if (dead) return;
    setProgress();
    if (pos >= queue.length) {
      current = null;
      over = true;
      if (onFinish) onFinish({ correct, total, mistakes });
      return;
    }
    const item = queue[pos];
    stage.scrollTop = 0;
    if (isCard(item.exercise)) {
      current = renderCard(stage, item.exercise, () => { pos++; stopSpeaking(); next(); });
      return;
    }
    current = renderExercise(stage, item.exercise, {
      retry: item.retry,
      salt: item.retry ? 'retry' : '',
      pool,
      onCheck: (res) => {
        answered++;
        if (res.correct) {
          if (!item.retry) correct++;
          combo++;
          if (combo >= 3) {
            comboEl.textContent = `🔥 ${combo} in a row`;
            comboEl.classList.remove('show'); void comboEl.offsetWidth; comboEl.classList.add('show');
          }
        } else {
          combo = 0;
          comboEl.classList.remove('show');
          if (!item.retry) {
            mistakes.push({ exercise: item.exercise, given: res.given, answer: res.answer, index: item.index });
            // Matching the same five pairs again teaches little: their words come back in Practice.
            if (item.exercise.type !== 'match') queue.push({ exercise: item.exercise, index: item.index, retry: true });
          }
        }
        fill.style.width = `${Math.round(((pos + 1) / queue.length) * 100)}%`;
        if (onProgress) onProgress({ done: pos + 1, total: queue.length, correct, last: res });
      },
      onAnswer: () => { pos++; stopSpeaking(); next(); },
      // 'one': only this exercise; 'all': no more speaking in this round
      onSkip: (scope) => {
        const before = queue.length;
        for (let i = queue.length - 1; i >= pos; i--) if (i === pos || (scope === 'all' && queue[i].exercise.type === 'speak')) queue.splice(i, 1);
        total -= before - queue.length;
        stopSpeaking();
        current.destroy();
        next();
      },
    });
  }

  const api = {
    el: root,
    canLeave: askLeave,
    destroy() {
      if (dead) return;
      dead = true;
      stopSpeaking();
      if (current) current.destroy();
      root.remove();
    },
  };
  next();
  return api;
}
