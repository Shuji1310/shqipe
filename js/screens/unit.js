// Unit page: hero, postcard, the 4 lessons, story and checkpoint.
import * as store from '../store.js';
import { getUnit, unitIndex, units } from '../content.js';
import { h, stars, toast, sheet, ruleCard, mascot, safeColor, inkOn } from '../ui.js';
import { navigate } from '../main.js';

function notFound(container, text) {
  container.append(h('div', { class: 'empty-state' },
    mascot('thinking', 120),
    h('h1', null, 'Not on the map yet'),
    h('p', null, text),
    h('a', { class: 'btn btn-primary', href: '#/' }, 'Back to the journey')));
}

/** The culture card, drawn as a postcard. `collected` adds the stamp. */
export function postcard(unit, { collected = false, open = false } = {}) {
  const c = unit.culture;
  if (!c || !c.text) return null;
  return h('details', { class: `postcard${collected ? ' collected' : ''}`, open },
    h('summary', { class: 'postcard-top' },
      h('span', { class: 'postcard-emoji', 'aria-hidden': 'true' }, c.emoji || unit.emoji || '📮'),
      h('span', { class: 'postcard-titles' },
        h('span', { class: 'postcard-kicker' }, `Postcard from ${unit.place}`),
        h('span', { class: 'postcard-title' }, c.title || unit.place)),
      h('span', { class: 'postcard-stamp', 'aria-hidden': 'true' }, collected ? '✓' : '?'),
      h('span', { class: 'postcard-chevron', 'aria-hidden': 'true' }, '▾')),
    h('p', { class: 'postcard-text' }, c.text),
    h('p', { class: 'postcard-foot' }, collected ? 'In your collection.' : 'Pass the checkpoint to add it to your collection.'));
}

function lessonRow(unit, lesson, i) {
  const done = store.isLessonDone(lesson.id);
  const open = store.isLessonUnlocked(lesson.id);
  const main = h('button', {
    type: 'button',
    class: `lesson-main${done ? ' done' : ''}${open ? '' : ' locked'}`,
    'aria-label': `Lesson ${i + 1}: ${lesson.title}. ${done ? `${store.lessonStars(lesson.id)} of 3 stars` : open ? 'Start' : 'Locked'}`,
    onclick: () => {
      if (!open) { toast(i > 0 && store.isUnitUnlocked(unit.id) ? `Finish lesson ${i} first.` : 'This stop is still locked.'); return; }
      navigate(`#/lesson/${lesson.id}`);
    },
  },
    h('span', { class: 'lesson-num', 'aria-hidden': 'true' }, done ? '✓' : open ? String(i + 1) : '🔒'),
    h('span', { class: 'lesson-text' },
      h('span', { class: 'lesson-title' }, lesson.title),
      lesson.goal ? h('span', { class: 'lesson-goal' }, lesson.goal) : null,
      done ? stars(store.lessonStars(lesson.id), { size: 'sm' }) : null),
    open && !done ? h('span', { class: 'lesson-go', 'aria-hidden': 'true' }, 'Start') : null);

  const rule = lesson.rule && open ? h('button', {
    type: 'button', class: 'lesson-rule', 'aria-label': `Read the rule: ${lesson.rule.title || lesson.title}`,
    onclick: () => sheet({ title: 'The rule', content: ruleCard(lesson.rule), className: 'sheet-tall' }),
  }, '📖') : null;

  return h('li', { class: 'lesson-row' }, main, rule);
}

export default {
  render(container, params) {
    const unit = getUnit(params.id);
    if (!unit) return notFound(container, 'This stop does not exist.');
    if (unit.missing) return notFound(container, `${unit.place} is still being mapped. Coming soon!`);

    const idx = unitIndex(unit.id);
    const color = safeColor(unit.color);
    const unlocked = store.isUnitUnlocked(unit.id);
    const passed = store.isUnitPassed(unit.id);
    const total = unit.lessons.length * 3;
    const got = unit.lessons.reduce((s, l) => s + store.lessonStars(l.id), 0);
    const lessonsDone = unit.lessons.filter((l) => store.isLessonDone(l.id)).length;
    const prev = idx > 0 ? units()[idx - 1] : null;

    container.style.setProperty('--unit', color);
    container.style.setProperty('--unit-ink', inkOn(color));

    container.append(h('header', { class: 'unit-hero' },
      h('a', { class: 'hero-back', href: '#/', 'aria-label': 'Back to the journey' }, '←'),
      h('span', { class: 'unit-emoji', 'aria-hidden': 'true' }, unit.emoji || '📍'),
      h('p', { class: 'unit-kicker' }, `Stop ${idx + 1}${unit.cefr ? ` · ${unit.cefr}` : ''}`),
      h('h1', { class: 'unit-place' }, unit.place),
      h('p', { class: 'unit-title' }, unit.title),
      unit.subtitle ? h('p', { class: 'unit-subtitle' }, unit.subtitle) : null,
      h('div', { class: 'unit-meta' },
        h('span', { class: 'unit-chip' }, `★ ${got}/${total}`),
        h('span', { class: 'unit-chip' }, `${lessonsDone}/${unit.lessons.length} lessons`),
        passed ? h('span', { class: 'unit-chip' }, '📮 collected') : null)));

    if (!unlocked) {
      container.append(h('div', { class: 'notice' },
        h('span', { class: 'notice-icon', 'aria-hidden': 'true' }, '🔒'),
        h('p', null, `This stop opens when you pass the ${prev ? prev.place : 'previous'} checkpoint. Already know this? Test out below.`)));
    }

    const card = postcard(unit, { collected: passed });
    if (card) container.append(card);

    container.append(
      h('h2', { class: 'section-title' }, 'Lessons'),
      h('ol', { class: 'lesson-list' }, unit.lessons.map((l, i) => lessonRow(unit, l, i))));

    // Story
    const storyOpen = store.isStoryUnlocked(unit.id);
    const storyDone = store.isStoryDone(unit.id);
    const extras = h('div', { class: 'unit-actions' });
    if (unit.story) {
      extras.append(h('button', {
        type: 'button', class: `action-card action-story${storyOpen ? '' : ' locked'}`,
        onclick: () => {
          if (!storyOpen) { toast(unlocked ? 'The story opens after lesson 2.' : 'This stop is still locked.'); return; }
          navigate(`#/story/${unit.id}`);
        },
      },
        h('span', { class: 'action-icon', 'aria-hidden': 'true' }, storyOpen ? '💬' : '🔒'),
        h('span', { class: 'action-text' },
          h('span', { class: 'action-title' }, `Story: ${unit.story.title || 'A short dialogue'}`),
          h('span', { class: 'action-sub' }, storyDone ? 'Read · tap to read again' : storyOpen ? 'A short dialogue with questions · +8 XP' : 'Opens after lesson 2')),
        storyDone ? h('span', { class: 'action-done', 'aria-hidden': 'true' }, '✓') : null));
    }

    // Checkpoint / test out
    if (unit.checkpoint && Array.isArray(unit.checkpoint.exercises) && unit.checkpoint.exercises.length) {
      const label = !unlocked ? 'Test out' : passed ? 'Checkpoint passed' : 'Checkpoint';
      const sub = !unlocked
        ? 'Score 80 % to skip ahead to the next stop.'
        : passed ? 'Tap to take it again.'
          : lessonsDone < unit.lessons.length ? 'Score 80 % to open the next stop. Best after all lessons.'
            : 'Score 80 % to collect the postcard and open the next stop.';
      extras.append(h('button', {
        type: 'button', class: `action-card action-checkpoint${passed ? ' passed' : ''}`,
        onclick: () => navigate(`#/checkpoint/${unit.id}`),
      },
        h('span', { class: 'action-icon', 'aria-hidden': 'true' }, !unlocked ? '⏩' : passed ? '📮' : '🚩'),
        h('span', { class: 'action-text' }, h('span', { class: 'action-title' }, label), h('span', { class: 'action-sub' }, sub)),
        passed ? h('span', { class: 'action-done', 'aria-hidden': 'true' }, '✓') : null));
    }
    container.append(extras);
  },
};
