// Phrasebook: travel phrases by situation, with favourites. #/phrasebook and #/phrasebook/<category>
import * as store from '../store.js';
import { loadJSON } from '../content.js';
import { h, clear, mascot, speakerButton, toast } from '../ui.js';
import { sfx } from '../audio.js';

const FAV_KEY = 'favPhrases'; // kept with the other small preferences in the saved state (see hand-over notes)
const TINTS = ['#e4572e', '#2e86ab', '#2a9d8f', '#b5651d', '#6d597a', '#c1440e', '#0081a7', '#9c4a7c', '#4f772d', '#d1495b'];

let data = null;
let alive = 0;

function clean(raw) {
  const cats = (raw && Array.isArray(raw.categories) ? raw.categories : [])
    .filter((c) => c && Array.isArray(c.phrases))
    .map((c, i) => ({
      id: String(c.id || `cat${i + 1}`),
      title: String(c.title || 'Phrases'),
      emoji: c.emoji || '💬',
      tint: TINTS[i % TINTS.length],
      phrases: c.phrases.filter((p) => p && p.sq && p.en),
    }))
    .filter((c) => c.phrases.length);
  return { categories: cats };
}

function favs() {
  const f = store.getFlag(FAV_KEY);
  return new Set(Array.isArray(f) ? f.filter((x) => typeof x === 'string') : []);
}

function phraseCard(p, set, onToggle) {
  const on = set.has(p.sq);
  const star = h('button', {
    type: 'button', class: `pb-star${on ? ' on' : ''}`, 'aria-pressed': String(on),
    'aria-label': on ? 'Remove from favourites' : 'Add to favourites',
    onclick: () => {
      const now = favs();
      const add = !now.has(p.sq);
      if (add) now.add(p.sq); else now.delete(p.sq);
      store.setFlag(FAV_KEY, [...now]);
      star.classList.toggle('on', add);
      star.setAttribute('aria-pressed', String(add));
      star.setAttribute('aria-label', add ? 'Remove from favourites' : 'Add to favourites');
      star.textContent = add ? '★' : '☆';
      sfx.tap();
      if (onToggle) onToggle(add);
    },
  }, on ? '★' : '☆');
  return h('li', { class: 'pb-phrase' },
    h('div', { class: 'pb-phrase-main' },
      h('p', { class: 'pb-sq', lang: 'sq' }, p.sq),
      h('p', { class: 'pb-en' }, p.en),
      p.pron ? h('p', { class: 'pb-pron' }, p.pron) : null,
      p.note ? h('p', { class: 'pb-note' }, p.note) : null),
    h('div', { class: 'pb-phrase-side' }, speakerButton(p.sq, { size: 'sm', label: `Listen: ${p.sq}` }), star));
}

function overview(container) {
  const set = favs();
  const all = data.categories.flatMap((c) => c.phrases);
  const favCount = all.filter((p) => set.has(p.sq)).length;
  container.append(
    h('header', { class: 'x-head' },
      h('a', { class: 'x-back', href: '#/words', 'aria-label': 'Back to words' }, '←'),
      h('div', { class: 'x-head-text' },
        h('h1', { class: 'x-title' }, 'Phrasebook'),
        h('p', { class: 'x-sub' }, `${all.length} ready-made phrases for the road.`))),
    h('div', { class: 'pb-cats' },
      h('a', { class: `pb-cat pb-cat-fav${favCount ? '' : ' is-empty'}`, href: '#/phrasebook/favourites' },
        h('span', { class: 'pb-cat-emoji', 'aria-hidden': 'true' }, '⭐'),
        h('span', { class: 'pb-cat-title' }, 'My favourites'),
        h('span', { class: 'pb-cat-count' }, favCount ? `${favCount} saved` : 'Tap ☆ to save')),
      data.categories.map((c) => h('a', { class: 'pb-cat', href: `#/phrasebook/${encodeURIComponent(c.id)}`, style: { '--unit': c.tint } },
        h('span', { class: 'pb-cat-emoji', 'aria-hidden': 'true' }, c.emoji),
        h('span', { class: 'pb-cat-title' }, c.title),
        h('span', { class: 'pb-cat-count' }, `${c.phrases.length} phrases`)))));
}

function category(container, id) {
  const set = favs();
  const isFav = id === 'favourites';
  const cat = isFav
    ? { title: 'My favourites', emoji: '⭐', tint: '#f6b93b', phrases: data.categories.flatMap((c) => c.phrases).filter((p) => set.has(p.sq)) }
    : data.categories.find((c) => c.id === id);
  const back = h('a', { class: 'x-back', href: '#/phrasebook', 'aria-label': 'Back to the phrasebook' }, '←');
  if (!cat) {
    container.append(h('header', { class: 'x-head' }, back), h('div', { class: 'empty-state x-empty' },
      mascot('thinking', 110), h('h2', null, 'No such chapter'), h('p', null, 'This page is not in the phrasebook.'),
      h('a', { class: 'btn btn-primary', href: '#/phrasebook' }, 'Open the phrasebook')));
    return;
  }
  container.style.setProperty('--unit', cat.tint);
  container.append(h('header', { class: 'x-head' }, back,
    h('div', { class: 'x-head-text' },
      h('h1', { class: 'x-title' }, h('span', { 'aria-hidden': 'true' }, `${cat.emoji} `), cat.title),
      h('p', { class: 'x-sub' }, isFav ? 'The phrases you starred.' : 'Tap the speaker to hear it, the star to keep it.'))));
  if (!cat.phrases.length) {
    container.append(h('div', { class: 'empty-state x-empty' },
      mascot('idle', 110), h('h2', null, 'No favourites yet'),
      h('p', null, 'Tap the ☆ next to any phrase and it waits for you here — handy at the café counter.'),
      h('a', { class: 'btn btn-primary', href: '#/phrasebook' }, 'Browse phrases')));
    return;
  }
  container.append(h('ul', { class: 'pb-list' }, cat.phrases.map((p) => phraseCard(p, set, (added) => {
    toast(added ? 'Saved to your favourites.' : 'Removed from favourites.', { ms: 1400 });
  }))));
}

export default {
  async render(container, params) {
    const ticket = ++alive;
    if (!data) {
      container.append(h('p', { class: 'x-loading', role: 'status' }, 'Opening the phrasebook…'));
      try { data = clean(await loadJSON('phrasebook.json')); } catch { data = null; }
      if (ticket !== alive) return;
      clear(container);
    }
    if (!data || !data.categories.length) {
      data = null;
      container.append(
        h('header', { class: 'x-head' }, h('a', { class: 'x-back', href: '#/words', 'aria-label': 'Back to words' }, '←'),
          h('div', { class: 'x-head-text' }, h('h1', { class: 'x-title' }, 'Phrasebook'))),
        h('div', { class: 'empty-state x-empty' },
          mascot('thinking', 110), h('h2', null, 'The phrasebook is not here yet'),
          h('p', null, 'It could not be loaded. Check your connection and come back.'),
          h('a', { class: 'btn btn-primary', href: '#/words' }, 'Back to words')));
      return;
    }
    if (params.id) category(container, params.id); else overview(container);
  },
  destroy() { alive += 1; },
};
