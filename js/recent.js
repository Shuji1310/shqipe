// Remembers which sentences were used lately, so practice picks others first.
import { getFlag, setFlag } from './store.js';
import { albanianText, normalize } from './check.js';

const KEEP = 80;
const keyOf = (text) => normalize(String(text || ''));
const list = () => { const l = getFlag('recent'); return Array.isArray(l) ? l : []; };

/** Call when an exercise is answered. */
export function noteUsed(ex) {
  const key = keyOf(albanianText(ex));
  if (!key) return;
  setFlag('recent', [...list().filter((k) => k !== key), key].slice(-KEEP));
}

/** The items in a new random order, those not used lately first and the latest ones last. text(item) -> its Albanian. */
export function freshFirst(items, text = (x) => x.sq) {
  const at = new Map(list().map((k, i) => [k, i]));
  return items.map((item) => ({ item, last: at.get(keyOf(text(item))) ?? -1, r: Math.random() }))
    .sort((a, b) => a.last - b.last || a.r - b.r).map((x) => x.item);
}
