// Grammar book: every rule card, grouped by stop. #/grammar and #/grammar/<lessonId>
import * as store from '../store.js';
import { units, getLesson, allLessons } from '../content.js';
import { h, clear, mascot, toast, ruleCard, safeColor, inkOn } from '../ui.js';
import { normalize, stripDiacritics } from '../check.js';
import { navigate } from '../main.js';

const fold = (s) => stripDiacritics(normalize(s));
let lastQuery = '';

function reached(lesson) { return store.isLessonDone(lesson.id) || store.isLessonUnlocked(lesson.id); }

function haystack(unit, lesson) {
  const rule = lesson.rule || {};
  return fold([unit.place, unit.title, unit.subtitle, lesson.title, rule.title, ...(rule.sections || []).map((s) => s && s.heading)].filter(Boolean).join(' · '));
}

function list(container) {
  const loaded = units().filter((u) => !u.missing && (u.lessons || []).some((l) => l.rule));
  container.append(h('header', { class: 'x-head' },
    h('a', { class: 'x-back', href: '#/words', 'aria-label': 'Back' }, '←'),
    h('div', { class: 'x-head-text' },
      h('h1', { class: 'x-title' }, 'Grammar book'),
      h('p', { class: 'x-sub' }, 'Every rule of the trip, ready to look up.'))));

  if (!loaded.length) {
    container.append(h('div', { class: 'empty-state x-empty' },
      mascot('thinking', 120),
      h('h2', null, 'The book is still empty'),
      h('p', null, 'The rules appear here as soon as the first stop is on the map.'),
      h('a', { class: 'btn btn-primary', href: '#/' }, 'To the lessons')));
    return;
  }

  const total = loaded.reduce((n, u) => n + u.lessons.filter((l) => l.rule).length, 0);
  const open = loaded.reduce((n, u) => n + u.lessons.filter((l) => l.rule && reached(l)).length, 0);
  const input = h('input', {
    type: 'search', class: 'x-search', placeholder: 'Search rules — e.g. plural, jam, gender',
    'aria-label': 'Search the grammar book', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', enterkeyhint: 'search', value: lastQuery,
  });
  const count = h('p', { class: 'x-count', 'aria-live': 'polite' });
  const groups = h('div', { class: 'gr-groups' });
  const none = h('div', { class: 'x-none', hidden: true }, mascot('thinking', 84), h('p', null, 'No rule matches that. Try a shorter word.'));
  const rows = [];

  for (const unit of loaded) {
    const color = safeColor(unit.color);
    const items = h('ul', { class: 'gr-list' });
    const group = h('section', { class: 'gr-group', style: { '--unit': color, '--unit-ink': inkOn(color) } },
      h('h2', { class: 'gr-unit' },
        h('span', { class: 'gr-unit-emoji', 'aria-hidden': 'true' }, unit.emoji || '📍'),
        h('span', { class: 'gr-unit-text' },
          h('span', { class: 'gr-unit-place' }, unit.place),
          h('span', { class: 'gr-unit-title' }, unit.subtitle || unit.title || ''))),
      items);
    unit.lessons.forEach((lesson, i) => {
      if (!lesson.rule) return;
      const ok = reached(lesson);
      const headings = (lesson.rule.sections || []).map((s) => s && s.heading).filter(Boolean);
      const row = h('li', null, h('button', {
        type: 'button', class: `gr-row${ok ? '' : ' locked'}`,
        'aria-label': `${lesson.rule.title || lesson.title}${ok ? '' : ' — locked'}`,
        onclick: () => {
          if (!ok) { toast(`You will meet this rule in ${unit.place}, lesson ${i + 1}.`); return; }
          navigate(`#/grammar/${lesson.id}`);
        },
      },
        h('span', { class: 'gr-num', 'aria-hidden': 'true' }, ok ? String(i + 1) : '🔒'),
        h('span', { class: 'gr-text' },
          h('span', { class: 'gr-title' }, lesson.rule.title || lesson.title),
          headings.length ? h('span', { class: 'gr-heads' }, headings.join(' · ')) : null),
        ok ? h('span', { class: 'gr-go', 'aria-hidden': 'true' }, '›') : null));
      items.append(row);
      rows.push({ row, group, text: haystack(unit, lesson) });
    });
    groups.append(group);
  }

  const apply = () => {
    lastQuery = input.value;
    const q = fold(input.value);
    let shown = 0;
    const visible = new Set();
    for (const r of rows) {
      const hit = !q || r.text.includes(q);
      r.row.hidden = !hit;
      if (hit) { shown += 1; visible.add(r.group); }
    }
    for (const g of groups.children) g.hidden = !visible.has(g);
    none.hidden = shown > 0;
    count.textContent = q ? `${shown} of ${total} rules` : `${open} of ${total} rules unlocked`;
  };
  input.addEventListener('input', apply);
  container.append(h('div', { class: 'x-searchbar' }, input), count, groups, none);
  apply();
}

function detail(container, lessonId) {
  const found = getLesson(lessonId);
  const back = h('a', { class: 'x-back', href: '#/grammar', 'aria-label': 'Back to the grammar book' }, '←');
  if (!found || !found.lesson.rule) {
    container.append(h('header', { class: 'x-head' }, back), h('div', { class: 'empty-state x-empty' },
      mascot('thinking', 120), h('h2', null, 'No such rule'), h('p', null, 'This page is not in the book.'),
      h('a', { class: 'btn btn-primary', href: '#/grammar' }, 'Open the book')));
    return;
  }
  const { unit, lesson, index } = found;
  const color = safeColor(unit.color);
  container.style.setProperty('--unit', color);
  container.style.setProperty('--unit-ink', inkOn(color));

  if (!reached(lesson)) {
    container.append(h('header', { class: 'x-head' }, back), h('div', { class: 'empty-state x-empty' },
      mascot('thinking', 120),
      h('h2', null, 'Not there yet'),
      h('p', null, `“${lesson.rule.title || lesson.title}” opens when you reach lesson ${index + 1} in ${unit.place}.`),
      h('a', { class: 'btn btn-primary', href: `#/unit/${unit.id}` }, `Go to ${unit.place}`)));
    return;
  }

  const ordered = allLessons().filter((x) => x.lesson.rule && reached(x.lesson));
  const at = ordered.findIndex((x) => x.lesson.id === lesson.id);
  const prev = at > 0 ? ordered[at - 1] : null;
  const next = at >= 0 && at < ordered.length - 1 ? ordered[at + 1] : null;
  const pageLink = (x, label, cls) => (x
    ? h('a', { class: `gr-page ${cls}`, href: `#/grammar/${x.lesson.id}` }, h('span', { class: 'gr-page-label' }, label), h('span', { class: 'gr-page-title' }, x.lesson.rule.title || x.lesson.title))
    : h('span', { class: 'gr-page gr-page-empty' }));

  container.append(
    h('header', { class: 'x-head' }, back,
      h('span', { class: 'unit-tag' }, h('span', { 'aria-hidden': 'true' }, unit.emoji || '📍'), ` ${unit.place} · Lesson ${index + 1}`)),
    h('div', { class: 'gr-card' }, ruleCard(lesson.rule)),
    h('a', { class: 'btn btn-primary btn-wide gr-practise', href: `#/lesson/${lesson.id}` },
      store.isLessonDone(lesson.id) ? 'Practise this lesson again' : 'Start this lesson'),
    h('nav', { class: 'gr-pages', 'aria-label': 'Other rules' }, pageLink(prev, '← Before', 'gr-prev'), pageLink(next, 'Next →', 'gr-next')));
}

export default {
  render(container, params) {
    clear(container);
    if (params.id) detail(container, params.id); else list(container);
  },
};
