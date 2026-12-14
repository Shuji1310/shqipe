// Loads the course JSON. Missing or broken unit files become "coming soon" placeholders.
import { attachContent } from './store.js';
import { buildLexicon, setLexicon, buildGlossary, setGlossary, setWordForms } from './check.js';

// The 12 stops of the trip — used for the map when a unit file is not there yet.
const PLACES = [
  ['Tiranë', 'Sounds and greetings', '🏙️', '#e4572e'],
  ['Durrës', 'Introducing yourself', '🏛️', '#2e86ab'],
  ['Shkodër', 'Things around you', '🏰', '#2a9d8f'],
  ['Berat', 'Numbers and age', '🪟', '#b5651d'],
  ['Gjirokastër', 'Family', '🏘️', '#6d597a'],
  ['Korçë', 'Food and café', '☕', '#c1440e'],
  ['Vlorë', 'Describing, colours', '🌊', '#0081a7'],
  ['Sarandë', 'Travel, directions', '⛵', '#00898a'],
  ['Prishtinë', 'Daily routine, time', '🕰️', '#3d5a80'],
  ['Prizren', 'Shopping, likes', '🕌', '#9c4a7c'],
  ['Theth', 'What happened', '🏔️', '#4f772d'],
  ['Ksamil', 'Plans', '🏝️', '#d1495b'],
];

const DEFAULT_IDS = PLACES.map((_, i) => `u${String(i + 1).padStart(2, '0')}`);
const base = new URL('../content/', import.meta.url);

let course = { units: [] };
let loading = null;

function placeholder(id) {
  const n = parseInt(String(id).slice(1), 10) || 0;
  const p = PLACES[n - 1] || [`Stop ${n}`, 'More to come', '📍', '#8a8178'];
  return { id, place: p[0], title: p[1], subtitle: '', emoji: p[2], color: p[3], missing: true, lessons: [] };
}

function usable(unit, id) {
  return unit && typeof unit === 'object' && unit.id === id && Array.isArray(unit.lessons) && unit.lessons.length > 0
    && unit.lessons.every((l) => l && typeof l.id === 'string' && Array.isArray(l.exercises));
}

/** Fetch any JSON file below content/ (e.g. 'alphabet.json'). Rejects when missing. */
export async function loadJSON(path) {
  const res = await fetch(new URL(path, base), { cache: 'no-cache' });
  if (!res.ok) throw new Error(`${path}: HTTP ${res.status}`);
  return res.json();
}

/** Load index + all units once. Never rejects. -> { units: [unit | {id, missing:true, …}] } */
export function loadCourse() {
  if (!loading) {
    loading = (async () => {
      let ids = DEFAULT_IDS;
      try {
        const idx = await loadJSON('index.json');
        if (Array.isArray(idx?.units) && idx.units.length) ids = idx.units.filter((x) => /^u\d+$/.test(x));
      } catch { /* keep defaults */ }
      const results = await Promise.allSettled(ids.map((id) => loadJSON(`units/${id}.json`)));
      const units = ids.map((id, i) => {
        const r = results[i];
        if (r.status === 'fulfilled' && usable(r.value, id)) {
          const ph = placeholder(id);
          return { ...r.value, place: r.value.place || ph.place, emoji: r.value.emoji || ph.emoji, color: r.value.color || ph.color };
        }
        return placeholder(id);
      });
      course = { units };
      attachContent(course);
      setLexicon(buildLexicon(units));
      setGlossary(buildGlossary(units));
      // word-by-word meanings for tap hints; optional
      loadJSON('glossary.json').then(setWordForms, () => {});
      return course;
    })();
  }
  return loading;
}

export function getCourse() { return course; }
export function units() { return course.units; }
export function getUnit(unitId) { return course.units.find((u) => u.id === unitId) || null; }
export function unitIndex(unitId) { return course.units.findIndex((u) => u.id === unitId); }

/** 'u03l2' -> { unit, lesson, index } or null */
export function getLesson(lessonId) {
  const m = /^(u\d+)l\d+$/.exec(String(lessonId));
  const unit = m && getUnit(m[1]);
  if (!unit || unit.missing) return null;
  const index = unit.lessons.findIndex((l) => l.id === lessonId);
  return index < 0 ? null : { unit, lesson: unit.lessons[index], index };
}

/** Every lesson of every loaded unit: [{unit, lesson, index}] */
export function allLessons() {
  const out = [];
  for (const unit of course.units) {
    if (unit.missing) continue;
    unit.lessons.forEach((lesson, index) => out.push({ unit, lesson, index }));
  }
  return out;
}
