// Words: the dictionary of everything learned so far.
import * as store from '../store.js';
import { units } from '../content.js';
import { h, clear, mascot, speakerButton, safeColor, inkOn } from '../ui.js';
import { normalize, stripDiacritics } from '../check.js';

const GENDER = { m: ['m', 'masculine'], f: ['f', 'feminine'], n: ['n', 'neuter'] };
const STRENGTH = ['Not in review yet', 'New', 'Fresh', 'Settling', 'Solid', 'Deep'];
const fold = (s) => stripDiacritics(normalize(s));
const PAGE = 60;

let memo = { query: '', unit: '' };

function topLinks() {
  const link = (hash, icon, title, sub) => h('a', { class: 'wd-link', href: hash },
    h('span', { class: 'wd-link-icon', 'aria-hidden': 'true' }, icon),
    h('span', { class: 'wd-link-text' }, h('span', { class: 'wd-link-title' }, title), h('span', { class: 'wd-link-sub' }, sub)));
  return h('div', { class: 'wd-links' },
    link('#/grammar', '📖', 'Grammar', 'every rule'),
    link('#/alphabet', '🔤', 'Alphabet', '36 letters'),
    link('#/phrasebook', '🧳', 'Phrasebook', 'for the road'));
}

function strengthDots(box) {
  return h('span', { class: 'wd-dots', role: 'img', 'aria-label': `Memory: ${STRENGTH[box] || STRENGTH[0]}` },
    [1, 2, 3, 4, 5].map((i) => h('span', { class: i <= box ? 'wd-dot on' : 'wd-dot' })));
}

function wordRow(w, box, unit) {
  const g = GENDER[w.gender];
  const more = h('div', { class: 'wd-more', hidden: true },
    w.pron ? h('p', { class: 'wd-pron' }, h('span', { class: 'wd-k' }, 'Say'), w.pron) : null,
    w.note ? h('p', { class: 'wd-note' }, h('span', { class: 'wd-k' }, 'Note'), w.note) : null,
    g ? h('p', { class: 'wd-note' }, h('span', { class: 'wd-k' }, 'Gender'), g[1]) : null,
    h('p', { class: 'wd-note' }, h('span', { class: 'wd-k' }, 'Memory'), strengthDots(box), ` ${STRENGTH[box] || STRENGTH[0]}`),
    unit ? h('p', { class: 'wd-note' }, h('span', { class: 'wd-k' }, 'From'), h('a', { href: `#/unit/${unit.id}` }, `${unit.emoji || '📍'} ${unit.place}`)) : null);
  const main = h('button', {
    type: 'button', class: 'wd-main', 'aria-expanded': 'false',
    onclick: () => {
      more.hidden = !more.hidden;
      main.setAttribute('aria-expanded', String(!more.hidden));
      row.classList.toggle('open', !more.hidden);
    },
  },
    h('span', { class: 'wd-emoji', 'aria-hidden': 'true' }, w.emoji || '·'),
    h('span', { class: 'wd-text' },
      h('span', { class: 'wd-sq', lang: 'sq' }, w.sq),
      h('span', { class: 'wd-en' }, w.en)),
    g ? h('span', { class: `gender gender-${w.gender} wd-gender`, title: g[1], 'aria-label': g[1] }, g[0]) : null);
  const row = h('li', { class: 'wd-row' },
    h('div', { class: 'wd-line' }, main, speakerButton(w.sq, { size: 'sm', label: `Listen: ${w.sq}` })),
    more);
  return row;
}

export default {
  render(container) {
    clear(container);
    const words = store.knownWords();
    const boxes = new Map(store.srsItems().filter((i) => i.kind === 'word').map((i) => [i.id, i.box || 1]));
    const unitById = new Map(units().map((u) => [u.id, u]));

    container.append(
      h('header', { class: 'x-head' },
        h('div', { class: 'x-head-text' },
          h('h1', { class: 'x-title' }, 'Look up'),
          h('p', { class: 'x-sub' }, words.length
            ? 'Rules, letters, phrases and all your words.'
            : 'Rules, letters and phrases. Your own words join lesson by lesson.'))),
      topLinks(),
      words.length ? h('h2', { class: 'section-title' }, 'Your words') : '');

    if (!words.length) {
      container.append(h('div', { class: 'empty-state x-empty' },
        mascot('idle', 110),
        h('h2', null, 'No words yet'),
        h('p', null, 'Every lesson you finish adds its words here, with sound, gender and notes.'),
        h('a', { class: 'btn btn-primary', href: '#/' }, 'Start a lesson')));
      return;
    }

    const index = words.map((w) => ({ w, text: `${fold(w.sq)} | ${fold(w.en)}`, sort: fold(w.sq) }))
      .sort((a, b) => a.sort.localeCompare(b.sort));
    const unitIds = [...new Set(words.map((w) => w.unitId))];
    if (!unitIds.includes(memo.unit)) memo.unit = '';

    const input = h('input', {
      type: 'search', class: 'x-search', placeholder: 'Search Albanian or English', 'aria-label': 'Search your words',
      autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', enterkeyhint: 'search', value: memo.query,
    });
    const count = h('p', { class: 'x-count', 'aria-live': 'polite' });
    const list = h('ul', { class: 'wd-list' });
    const moreBtn = h('button', { type: 'button', class: 'btn btn-ghost btn-wide wd-showmore', hidden: true });
    const none = h('div', { class: 'x-none', hidden: true }, mascot('thinking', 84), h('p', null, 'No word like that in your suitcase yet.'));
    let limit = PAGE;

    const chip = (id, label, color) => h('button', {
      type: 'button', class: 'x-chip', 'aria-pressed': String(memo.unit === id),
      style: color ? { '--unit': color, '--unit-ink': inkOn(color) } : null,
      onclick: () => {
        memo.unit = id;
        limit = PAGE;
        for (const c of chips.children) c.setAttribute('aria-pressed', String(c === btnOf.get(id)));
        draw();
      },
    }, label);
    const btnOf = new Map();
    const chips = h('div', { class: 'x-chips', role: 'group', 'aria-label': 'Filter by stop' });
    btnOf.set('', chip('', 'All'));
    for (const id of unitIds) {
      const u = unitById.get(id);
      btnOf.set(id, chip(id, u ? `${u.emoji || ''} ${u.place}`.trim() : id, u ? safeColor(u.color) : null));
    }
    chips.append(...btnOf.values());

    function draw() {
      memo.query = input.value;
      const q = fold(input.value);
      const hits = index.filter((x) => (!memo.unit || x.w.unitId === memo.unit) && (!q || x.text.includes(q)));
      clear(list);
      for (const x of hits.slice(0, limit)) {
        list.append(wordRow(x.w, boxes.get(x.w.srsId) || 0, unitById.get(x.w.unitId)));
      }
      none.hidden = hits.length > 0;
      moreBtn.hidden = hits.length <= limit;
      moreBtn.textContent = `Show ${Math.min(PAGE, hits.length - limit)} more`;
      count.textContent = q || memo.unit ? `${hits.length} of ${words.length} words` : `${words.length} words · A to Zh`;
    }
    input.addEventListener('input', () => { limit = PAGE; draw(); });
    moreBtn.addEventListener('click', () => { limit += PAGE; draw(); });

    container.append(h('div', { class: 'x-searchbar' }, input), unitIds.length > 1 ? chips : '', count, list, moreBtn, none);
    draw();
  },
};
