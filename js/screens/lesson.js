// Lesson player (start page → small steps of words, rule and exercises → results) and the test of a stop.
import * as store from '../store.js';
import { getLesson, getUnit, units, unitIndex, allLessons } from '../content.js';
import { h, clear, mascot, mdEl, ruleCard, sheet, stars, toast, confetti, safeColor, inkOn } from '../ui.js';
import { runSession, setHints } from '../exercises.js';
import { sfx, voiceNotice } from '../audio.js';
import { promptText } from '../check.js';
import { navigate, leaveTo } from '../main.js';
import { reminderCard } from '../reminders.js';
import { canRecognise } from '../speech.js';
import { lessonSentences } from '../speaking.js';
import { lessonSteps, replaySteps } from '../steps.js';
import { freshFirst } from '../recent.js';
import { wordList } from '../cards.js';
import { postcard } from './unit.js';

function blocked(container, title, text, backHash) {
  container.append(h('div', { class: 'empty-state' },
    mascot('thinking', 120), h('h1', null, title), h('p', null, text),
    h('a', { class: 'btn btn-primary', href: backHash }, 'Go back')));
}

/** One page with a button at the bottom: the start of a lesson or a test. */
function startPage(container, { onClose, body, buttons }) {
  clear(container).append(h('div', { class: 'pager' },
    h('header', { class: 'session-head' },
      h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Close', onclick: onClose }, '✕')),
    h('div', { class: 'pager-stage' }, h('div', { class: 'page page-intro' }, body)),
    h('footer', { class: 'pager-foot' }, buttons)));
}

function introPage(unit, lesson, index, done) {
  return h('div', { class: 'intro' },
    h('span', { class: 'unit-tag' }, h('span', { 'aria-hidden': 'true' }, unit.emoji || '📍'), ` ${unit.place} · Lesson ${index + 1} of ${unit.lessons.length}`),
    h('h1', { class: 'intro-title' }, lesson.title),
    lesson.goal ? h('div', { class: 'goal-card' },
      h('span', { class: 'goal-kicker' }, 'After this lesson'),
      h('p', { class: 'goal-text' }, lesson.goal)) : null,
    h('div', { class: 'bubble-row' },
      mascot(done ? 'happy' : 'idle', 104),
      h('p', { class: 'bubble' }, done
        ? 'You know this one. Practise it again: the questions come in a new order.'
        : `We go in small steps: learn a little, then try it. ${(lesson.vocab || []).length} new words today. Mistakes are fine.`)));
}

/** Sentences of the other finished lessons, those not used lately first. */
function olderSentences(lesson) {
  const done = allLessons().map((x) => x.lesson).filter((l) => l.id !== lesson.id && store.isLessonDone(l.id));
  return freshFirst(done.flatMap(lessonSentences));
}

function ruleSheet(lesson) {
  sheet({
    title: 'Rule and words',
    content: h('div', null, ruleCard(lesson.rule), (lesson.vocab || []).length ? [h('h2', { class: 'section-title' }, 'New words'), wordList(lesson.vocab)] : null),
    className: 'sheet-tall',
  });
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

/** What the big button after a lesson does: always the next step of the course. */
function afterLesson(unit) {
  const step = store.nextStep();
  if (step.type === 'lesson') return { label: 'Next lesson', go: () => navigate(`#/lesson/${step.lessonId}`, { replace: true }) };
  if (step.type === 'checkpoint') return { label: 'Next: the test', go: () => navigate(`#/checkpoint/${step.unitId}`, { replace: true }) };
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
    h('p', { class: 'results-note' }, outcome.firstTime
      ? 'These words come back tomorrow in Practice, so you remember them.'
      : result.mistakes.length ? 'Well practised!' : 'Not a single mistake. Shqipe is impressed.'),
    mistakeList(result.mistakes),
    store.settings().reminder || store.getFlag('reminderSeen') ? null : reminderCard(),
    lesson.rule ? h('button', { type: 'button', class: 'btn btn-ghost btn-wide', onclick: () => ruleSheet(lesson) }, '📖 See the rule and words again') : null,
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
      return blocked(container, 'Still locked', index > 0 && store.isUnitUnlocked(unit.id) ? `Finish lesson ${index} first.` : 'Pass the test of the stop before it first.', `#/unit/${unit.id}`);
    }
    const color = safeColor(unit.color);
    container.style.setProperty('--unit', color);
    container.style.setProperty('--unit-ink', inkOn(color));
    const toUnit = () => leaveTo(`#/unit/${unit.id}`);

    const start = (replay) => {
      const note = voiceNotice();
      if (note) toast(note, { ms: 6000 });
      const ruleBtn = lesson.rule ? h('button', {
        type: 'button', class: 'rule-btn', 'aria-label': 'Open the rule and the words',
        onclick: () => ruleSheet(lesson),
      }, h('span', { 'aria-hidden': 'true' }, '📖'), ' Rule') : null;
      const speaking = store.settings().speaking && canRecognise();
      const options = { say: speaking ? (replay ? 1 : 2) : 0, older: speaking ? olderSentences(lesson) : [], order: freshFirst };
      active = runSession(container, (replay ? replaySteps : lessonSteps)(lesson, options), {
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

    const done = store.isLessonDone(lesson.id);
    const button = (cls, label, replay) => h('button', { type: 'button', class: `btn ${cls}`, onclick: () => start(replay) }, label);
    startPage(container, {
      onClose: toUnit,
      body: introPage(unit, lesson, index, done),
      buttons: done
        ? [button('btn-ghost', 'Full lesson', false), button('btn-primary btn-grow', 'Practise again', true)]
        : button('btn-primary btn-grow', 'Start', false),
    });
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
        h('p', { class: 'results-sub' }, `You scored ${pct}% — you need 80%. Look at what slipped, then try again.`)),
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
    if (!list.length) return blocked(container, 'No test here yet', 'This stop is still being mapped.', '#/');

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
        title: `${unit.place} test`,
        onQuit: toUnit,
        onFinish: (result) => {
          active = null;
          const outcome = store.completeCheckpoint(unit.id, result);
          checkpointResults(container, { unit, result, outcome });
        },
      });
    };

    startPage(container, {
      onClose: toUnit,
      body: h('div', { class: 'intro' },
        h('span', { class: 'unit-tag' }, h('span', { 'aria-hidden': 'true' }, unit.emoji || '📍'), ` ${unit.place} · ${testOut ? 'Skip ahead' : 'Test'}`),
        h('h1', { class: 'intro-title' }, testOut ? 'Know this already?' : passed ? 'Once more for fun' : 'Show what you know'),
        h('div', { class: 'goal-card' },
          h('span', { class: 'goal-kicker' }, 'How it works'),
          h('p', { class: 'goal-text' }, `${list.length} questions about this stop. Get 80% right at the first try to ${testOut ? 'skip it' : 'open the next stop'}.`)),
        h('div', { class: 'bubble-row' },
          mascot('thinking', 104),
          h('p', { class: 'bubble' }, 'No rule to look at this time, but every answer is still explained. You can try as often as you like.'))),
      buttons: h('button', { type: 'button', class: 'btn btn-primary btn-grow', onclick: start }, 'Start the test'),
    });
  },
  canLeave: () => (active ? active.canLeave() : true),
  destroy() {
    setHints(true);
    if (active) { active.destroy(); active = null; }
  },
};
