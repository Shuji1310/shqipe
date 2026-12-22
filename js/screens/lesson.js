// Lesson player (intro → rule → new words → exercises → results) and the unit checkpoint.
import * as store from '../store.js';
import { getLesson, getUnit, units, unitIndex } from '../content.js';
import { h, clear, mascot, mdEl, ruleSection, ruleTip, ruleCard, sheet, stars, toast, confetti, speakerButton, safeColor, inkOn, scrollBehavior } from '../ui.js';
import { runSession, setHints } from '../exercises.js';
import { sfx, canSpeak, voiceNotice, stopSpeaking, speak } from '../audio.js';
import { promptText } from '../check.js';
import { navigate, leaveTo } from '../main.js';
import { reminderCard } from '../reminders.js';
import { canRecognise } from '../speech.js';
import { withSpeaking } from '../speaking.js';
import { postcard } from './unit.js';

const GENDER = { m: 'masculine', f: 'feminine', n: 'neuter' };

function blocked(container, title, text, backHash) {
  container.append(h('div', { class: 'empty-state' },
    mascot('thinking', 120), h('h1', null, title), h('p', null, text),
    h('a', { class: 'btn btn-primary', href: backHash }, 'Go back')));
}

// ---------- pager used for intro / rule / words ----------
function pager(container, pages, { onQuit, onDone, doneLabel }) {
  let i = 0;
  let first = true;
  const dots = h('div', { class: 'pager-dots', 'aria-hidden': 'true' }, pages.map(() => h('span', { class: 'dot' })));
  const stage = h('div', { class: 'pager-stage' });
  const back = h('button', { type: 'button', class: 'btn btn-ghost', onclick: () => go(i - 1) }, 'Back');
  const next = h('button', { type: 'button', class: 'btn btn-primary btn-grow', onclick: () => (i === pages.length - 1 ? onDone() : go(i + 1)) });
  const root = h('div', { class: 'pager' },
    h('header', { class: 'session-head' },
      h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Close', onclick: onQuit }, '✕'),
      dots),
    stage,
    h('footer', { class: 'pager-foot' }, back, next));

  function go(n) {
    i = Math.max(0, Math.min(pages.length - 1, n));
    stopSpeaking();
    const page = pages[i];
    clear(stage).append(h('div', { class: `page page-${page.kind}` }, page.el));
    stage.scrollTop = 0;
    [...dots.children].forEach((d, j) => d.classList.toggle('on', j <= i));
    back.hidden = i === 0;
    next.textContent = i === pages.length - 1 ? doneLabel : page.next || 'Next';
    if (!first) sfx.tap();
    first = false;
  }
  clear(container).append(root);
  go(0);
  return { go };
}

function introPage(unit, lesson, index) {
  const done = store.isLessonDone(lesson.id);
  return h('div', { class: 'intro' },
    h('span', { class: 'unit-tag' }, h('span', { 'aria-hidden': 'true' }, unit.emoji || '📍'), ` ${unit.place} · Lesson ${index + 1} of ${unit.lessons.length}`),
    h('h1', { class: 'intro-title' }, lesson.title),
    lesson.goal ? h('div', { class: 'goal-card' },
      h('span', { class: 'goal-kicker' }, 'After this lesson'),
      h('p', { class: 'goal-text' }, lesson.goal)) : null,
    h('div', { class: 'bubble-row' },
      mascot(done ? 'happy' : 'idle', 104),
      h('p', { class: 'bubble' }, done
        ? 'Back for more stars? The rule is there if you need it.'
        : 'First the rule, then a few new words, then we practise. No hearts to lose — mistakes just come back once.')),
    h('ul', { class: 'plan' },
      h('li', null, h('span', { 'aria-hidden': 'true' }, '📖'), ' The rule'),
      h('li', null, h('span', { 'aria-hidden': 'true' }, '🗂️'), ` ${(lesson.vocab || []).length} new words`),
      h('li', null, h('span', { 'aria-hidden': 'true' }, '✍️'), ` ${(lesson.exercises || []).length} exercises`),
      store.settings().speaking && canRecognise() ? h('li', null, h('span', { 'aria-hidden': 'true' }, '🎤'), ' 2 to say out loud') : null));
}

function rulePages(rule) {
  if (!rule) return [];
  const sections = Array.isArray(rule.sections) ? rule.sections : [];
  const count = 1 + sections.length;
  const kicker = (n) => h('p', { class: 'page-kicker' }, `The rule · ${n} / ${count}`);
  const pages = [{
    kind: 'rule',
    el: h('div', { class: 'rule-page' }, kicker(1),
      h('h1', { class: 'rule-title' }, rule.title || 'The rule'),
      rule.intro ? mdEl(rule.intro, 'rule-intro') : null,
      sections.length ? null : ruleTip(rule.tip)),
  }];
  sections.forEach((s, i) => {
    pages.push({
      kind: 'rule',
      el: h('div', { class: 'rule-page' }, kicker(i + 2), ruleSection(s), i === sections.length - 1 ? ruleTip(rule.tip) : null),
    });
  });
  return pages;
}

function wordCard(w, i, n) {
  return h('li', { class: 'word-card' },
    h('span', { class: 'word-count' }, `${i + 1} / ${n}`),
    h('span', { class: 'word-emoji', 'aria-hidden': 'true' }, w.emoji || '🔤'),
    h('div', { class: 'word-main' },
      h('span', { class: 'word-sq', lang: 'sq' }, w.sq),
      speakerButton(w.sq, { size: 'md', label: `Listen: ${w.sq}` })),
    w.pron ? h('span', { class: 'word-pron' }, w.pron) : null,
    h('span', { class: 'word-en' }, w.en),
    GENDER[w.gender] ? h('span', { class: `gender gender-${w.gender}` }, GENDER[w.gender]) : null,
    w.note ? h('span', { class: 'word-note' }, w.note) : null);
}

function wordsPage(vocab) {
  const list = h('ul', { class: 'word-carousel', tabindex: '0', 'aria-label': 'New words' }, vocab.map((w, i) => wordCard(w, i, vocab.length)));
  // Each word is read out as its card slides into view.
  if (canSpeak() && typeof IntersectionObserver === 'function') {
    let last = null;
    const io = new IntersectionObserver((entries) => {
      for (const en of entries) {
        if (en.isIntersecting && en.target !== last && en.target.isConnected) {
          last = en.target;
          const i = [...list.children].indexOf(en.target);
          if (vocab[i]) speak(vocab[i].sq, { auto: true });
        }
      }
    }, { root: list, threshold: 0.7 });
    [...list.children].forEach((c) => io.observe(c));
  }
  const step = (dir) => {
    const card = list.querySelector('.word-card');
    if (card) list.scrollBy({ left: dir * (card.offsetWidth + 12), behavior: scrollBehavior() });
  };
  return h('div', { class: 'words-page' },
    h('p', { class: 'page-kicker' }, 'New words'),
    h('h1', { class: 'words-title' }, 'Meet the words'),
    h('p', { class: 'words-hint' }, canSpeak() ? 'Swipe through and repeat each word out loud.' : 'Swipe through — say each one out loud.'),
    list,
    h('div', { class: 'carousel-nav' },
      h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Previous word', onclick: () => step(-1) }, '‹'),
      h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Next word', onclick: () => step(1) }, '›')));
}

// ---------- results ----------
function mistakeList(mistakes) {
  if (!mistakes.length) return null;
  return h('section', { class: 'mistakes' },
    h('h2', { class: 'section-title' }, mistakes.length === 1 ? 'One to remember' : `${mistakes.length} to remember`),
    h('ul', { class: 'mistake-list' }, mistakes.map((m) => {
      const ex = m.exercise;
      return h('li', { class: 'mistake' },
        h('p', { class: 'mistake-prompt' }, promptText(ex)),
        ex.type !== 'match' && m.given ? h('p', { class: 'mistake-given' }, h('span', { class: 'tag tag-bad' }, 'You'), ' ', m.given) : null,
        ex.type !== 'match' ? h('p', { class: 'mistake-answer' }, h('span', { class: 'tag tag-good' }, 'Correct'), ' ', m.answer) : null,
        ex.explain ? mdEl(ex.explain, 'mistake-explain') : null);
    })));
}

function statTile(value, label, cls = '') {
  return h('div', { class: `tile ${cls}`.trim() }, h('span', { class: 'tile-value' }, value), h('span', { class: 'tile-label' }, label));
}

function achievementChips(list) {
  if (!list || !list.length) return null;
  return h('div', { class: 'earned' }, list.map((a) => h('div', { class: 'earned-chip' },
    h('span', { class: 'earned-emoji', 'aria-hidden': 'true' }, a.emoji),
    h('span', null, h('strong', null, a.title), h('span', { class: 'earned-desc' }, a.desc)))));
}

/** What the big button after a lesson does: the next open step of today, else the next lesson. */
function afterLesson(unit) {
  const review = store.todayPlan().find((s) => s.kind === 'review' && !s.done && s.due > 0);
  if (review) return { label: 'Next: review', go: () => navigate('#/review', { replace: true }) };
  const step = store.nextStep();
  if (step.type === 'lesson') return { label: 'Next lesson', go: () => navigate(`#/lesson/${step.lessonId}`, { replace: true }) };
  if (step.type === 'checkpoint') return { label: 'To the checkpoint', go: () => navigate(`#/checkpoint/${step.unitId}`, { replace: true }) };
  return { label: 'Continue', go: () => leaveTo(`#/unit/${unit.id}`) };
}

function lessonResults(container, { unit, lesson, result, outcome }) {
  const next = afterLesson(unit);
  const pct = result.total ? Math.round((result.correct / result.total) * 100) : 100;
  const s = store.streak();
  const headline = outcome.stars === 3 ? ['Shkëlqyeshëm!', 'Excellent'] : outcome.stars === 2 ? ['Urime!', 'Congratulations'] : ['Mbaruam!', 'Done'];
  clear(container).append(h('div', { class: 'results' },
    h('div', { class: 'results-top' },
      mascot('cheer', 132),
      h('h1', { class: 'results-title', lang: 'sq' }, headline[0]),
      h('p', { class: 'results-sub' }, `${headline[1]} — “${lesson.title}” is done.`),
      stars(outcome.stars, { size: 'xl' })),
    h('div', { class: 'tiles' },
      statTile(`+${outcome.xp}`, 'XP', 'tile-xp'),
      statTile(`${pct}%`, 'first try', 'tile-acc'),
      statTile(`🔥 ${s.current}`, s.current === 1 ? 'day streak' : 'day streak', 'tile-streak')),
    achievementChips(outcome.newAchievements),
    mistakeList(result.mistakes),
    result.mistakes.length ? null : h('p', { class: 'results-note' }, 'Not a single mistake. Shqipe is impressed.'),
    store.settings().reminder || store.getFlag('reminderSeen') ? null : reminderCard(),
    lesson.rule ? h('button', { type: 'button', class: 'btn btn-ghost btn-wide', onclick: () => sheet({ title: 'The rule', content: ruleCard(lesson.rule), className: 'sheet-tall' }) }, '📖 Read the rule again') : null,
    h('div', { class: 'results-foot' },
      h('button', { type: 'button', class: 'btn btn-ghost', onclick: () => leaveTo('#/') }, 'Finish'),
      h('button', { type: 'button', class: 'btn btn-primary btn-grow', onclick: next.go }, next.label))));
  window.scrollTo(0, 0);
  sfx.finish();
  confetti();
}

// ---------- lesson screen ----------
let active = null; // running session, so destroy() can stop it

export const lessonScreen = {
  tabbar: false,
  render(container, params) {
    const found = getLesson(params.id);
    if (!found) return blocked(container, 'Lesson not found', 'This lesson is not on the map (yet).', '#/');
    const { unit, lesson, index } = found;
    if (!store.isLessonUnlocked(lesson.id)) {
      return blocked(container, 'Still locked', index > 0 && store.isUnitUnlocked(unit.id) ? `Finish lesson ${index} first.` : 'Pass the previous checkpoint first — or test out of it.', `#/unit/${unit.id}`);
    }
    const color = safeColor(unit.color);
    container.style.setProperty('--unit', color);
    container.style.setProperty('--unit-ink', inkOn(color));
    const toUnit = () => leaveTo(`#/unit/${unit.id}`);

    const start = () => {
      const note = voiceNotice();
      if (note) toast(note, { ms: 6000 });
      const ruleBtn = lesson.rule ? h('button', {
        type: 'button', class: 'rule-btn', 'aria-label': 'Open the rule',
        onclick: () => sheet({ title: 'The rule', content: ruleCard(lesson.rule), className: 'sheet-tall' }),
      }, h('span', { 'aria-hidden': 'true' }, '📖'), ' Rule') : null;
      const speaking = store.settings().speaking && canRecognise();
      active = runSession(container, speaking ? withSpeaking(lesson.exercises || [], lesson) : lesson.exercises || [], {
        title: lesson.title,
        headerExtra: ruleBtn,
        onQuit: toUnit,
        onFinish: (result) => {
          active = null;
          const outcome = store.completeLesson(lesson.id, result);
          lessonResults(container, { unit, lesson, result, outcome });
        },
      });
    };

    const pages = [{ kind: 'intro', el: introPage(unit, lesson, index), next: 'Show me the rule' }, ...rulePages(lesson.rule)];
    if ((lesson.vocab || []).length) pages.push({ kind: 'words', el: wordsPage(lesson.vocab) });
    if (pages.length > 1 && !lesson.rule) pages[0].next = 'Next';
    pager(container, pages, { onQuit: toUnit, onDone: start, doneLabel: 'Start practising' });

    if (store.isLessonDone(lesson.id)) {
      // Returning learners may jump straight to practice.
      const skip = h('button', { type: 'button', class: 'btn btn-ghost btn-wide skip-btn', onclick: start }, 'Skip to practice');
      pages[0].el.append(skip);
    }
  },
  canLeave: () => (active ? active.canLeave() : true),
  destroy() {
    if (active) { active.destroy(); active = null; }
  },
};

// ---------- checkpoint screen ----------
function checkpointResults(container, { unit, result, outcome }) {
  const pct = Math.round(outcome.score * 100);
  const idx = unitIndex(unit.id);
  const nextUnit = units()[idx + 1];
  const retry = () => navigate(`#/checkpoint/${unit.id}`);
  const back = () => leaveTo(`#/unit/${unit.id}`);

  if (outcome.passed) {
    const card = postcard(unit, { collected: true, open: true });
    clear(container).append(h('div', { class: 'results results-pass' },
      h('div', { class: 'results-top' },
        mascot('cheer', 132),
        h('h1', { class: 'results-title', lang: 'sq' }, 'Urime!'),
        h('p', { class: 'results-sub' }, outcome.firstPass ? `Postcard unlocked — ${unit.place} is yours.` : `${unit.place} passed again.`)),
      h('div', { class: 'tiles' },
        statTile(`${pct}%`, 'score', 'tile-acc'),
        statTile(`+${outcome.xp}`, 'XP', 'tile-xp'),
        statTile(`${result.correct}/${result.total}`, 'first try', 'tile-streak')),
      card ? h('div', { class: 'postcard-reveal' }, card) : null,
      nextUnit && !nextUnit.missing
        ? h('p', { class: 'results-note' }, `Next stop open: ${nextUnit.emoji || ''} ${nextUnit.place}.`)
        : h('p', { class: 'results-note' }, nextUnit ? `${nextUnit.place} is still being mapped — coming soon.` : 'That was the last stop. Rrugë të mbarë!'),
      achievementChips(outcome.newAchievements),
      mistakeList(result.mistakes),
      h('div', { class: 'results-foot' },
        h('button', { type: 'button', class: 'btn btn-primary btn-grow', onclick: () => navigate(nextUnit && !nextUnit.missing ? `#/unit/${nextUnit.id}` : '#/', { replace: true }) }, 'Continue'))));
    sfx.finish();
    confetti({ count: 160 });
  } else {
    clear(container).append(h('div', { class: 'results results-fail' },
      h('div', { class: 'results-top' },
        mascot('thinking', 120),
        h('h1', { class: 'results-title' }, 'Almost there'),
        h('p', { class: 'results-sub' }, `You scored ${pct}% — the checkpoint needs 80%. Look at what slipped, then try again.`)),
      h('div', { class: 'tiles' },
        statTile(`${pct}%`, 'score', 'tile-acc'),
        statTile('80%', 'to pass', 'tile-xp'),
        statTile(`${result.correct}/${result.total}`, 'first try', 'tile-streak')),
      mistakeList(result.mistakes),
      h('div', { class: 'results-foot' },
        h('button', { type: 'button', class: 'btn btn-ghost', onclick: back }, 'Back to the stop'),
        h('button', { type: 'button', class: 'btn btn-primary btn-grow', onclick: retry }, 'Try again'))));
  }
  window.scrollTo(0, 0);
}

export const checkpointScreen = {
  tabbar: false,
  render(container, params) {
    setHints(false); // a checkpoint is a test: no word hints
    const unit = getUnit(params.id);
    const list = unit && !unit.missing && unit.checkpoint && Array.isArray(unit.checkpoint.exercises) ? unit.checkpoint.exercises : [];
    if (!list.length) return blocked(container, 'No checkpoint here yet', 'This stop is still being mapped.', '#/');

    const color = safeColor(unit.color);
    container.style.setProperty('--unit', color);
    container.style.setProperty('--unit-ink', inkOn(color));
    const testOut = !store.isUnitUnlocked(unit.id);
    const passed = store.isUnitPassed(unit.id);
    const toUnit = () => leaveTo(`#/unit/${unit.id}`);

    const start = () => {
      const note = voiceNotice();
      if (note) toast(note, { ms: 6000 });
      active = runSession(container, list, {
        title: `${unit.place} checkpoint`,
        onQuit: toUnit,
        onFinish: (result) => {
          active = null;
          const outcome = store.completeCheckpoint(unit.id, result);
          checkpointResults(container, { unit, result, outcome });
        },
      });
    };

    container.append(h('div', { class: 'pager' },
      h('header', { class: 'session-head' },
        h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Close', onclick: toUnit }, '✕')),
      h('div', { class: 'pager-stage' }, h('div', { class: 'page page-intro' }, h('div', { class: 'intro' },
        h('span', { class: 'unit-tag' }, h('span', { 'aria-hidden': 'true' }, unit.emoji || '📍'), ` ${unit.place} · ${testOut ? 'Test out' : 'Checkpoint'}`),
        h('h1', { class: 'intro-title' }, testOut ? 'Know this already?' : passed ? 'Once more for fun' : 'Show what you know'),
        h('div', { class: 'goal-card' },
          h('span', { class: 'goal-kicker' }, 'How it works'),
          h('p', { class: 'goal-text' }, `${list.length} questions from the whole stop. Score 80% at the first try to ${testOut ? 'skip ahead' : 'collect the postcard and open the next stop'}.`)),
        h('div', { class: 'bubble-row' },
          mascot('thinking', 104),
          h('p', { class: 'bubble' }, 'No rule card this time — but every answer is still explained.'))))),
      h('footer', { class: 'pager-foot' },
        h('button', { type: 'button', class: 'btn btn-primary btn-grow', onclick: start }, testOut ? 'Start the test' : 'Start the checkpoint'))));
  },
  canLeave: () => (active ? active.canLeave() : true),
  destroy() {
    setHints(true);
    if (active) { active.destroy(); active = null; }
  },
};
