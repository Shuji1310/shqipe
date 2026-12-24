// DOM helpers, markdown-lite, bottom sheet, toast, confetti, Shqipe the eagle, rule cards.
import { speak, sfx } from './audio.js';

// ---------- escaping + elements ----------
const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export function esc(value) { return String(value ?? '').replace(/[&<>"']/g, (c) => ESC[c]); }

class Raw { constructor(s) { this.s = String(s); } toString() { return this.s; } }
/** Mark a string as already-safe HTML for the html`` tag (only for markup produced by this file). */
export function raw(s) { return new Raw(s); }

/** Tagged template that escapes every interpolated value: html`<b>${userText}</b>` -> string */
export function html(strings, ...values) {
  let out = '';
  strings.forEach((s, i) => {
    out += s;
    if (i < values.length) {
      const v = values[i];
      out += Array.isArray(v) ? v.map((x) => (x instanceof Raw ? x.s : esc(x))).join('') : v instanceof Raw ? v.s : esc(v);
    }
  });
  return out;
}

const PROPS = new Set(['value', 'checked', 'disabled', 'textContent', 'hidden', 'open', 'selected']);

/**
 * h('button', {class:'btn', onclick: fn, 'aria-label':'Play'}, 'text', childEl, [more])
 * Strings become text nodes (never parsed as HTML).
 */
export function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'style' && typeof v === 'object') {
      for (const [sk, sv] of Object.entries(v)) sk.startsWith('--') ? el.style.setProperty(sk, sv) : (el.style[sk] = sv);
    } else if (k === 'dataset') Object.assign(el.dataset, v);
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (PROPS.has(k)) el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  append(el, kids);
  return el;
}

export function append(el, kids) {
  for (const kid of [].concat(kids)) {
    if (kid == null || kid === false) continue;
    if (Array.isArray(kid)) append(el, kid);
    else el.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
  }
  return el;
}

export function clear(el) { while (el.firstChild) el.removeChild(el.firstChild); return el; }

/** Parse trusted, static markup (icons, mascot) into an element. Never pass content data here. */
function fromMarkup(markup) {
  const t = document.createElement('template');
  t.innerHTML = markup.trim();
  return t.content.firstElementChild;
}

// ---------- markdown-lite ----------
function inline(escaped) {
  return escaped
    .replace(/\*\*([^*]+?)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[^*\w])\*([^*\s][^*]*?)\*(?![*\w])/g, '$1<em>$2</em>')
    .replace(/`([^`]+?)`/g, '<code>$1</code>');
}

/** Inline-only markdown (**bold**, *italic*, `code`). HTML is escaped first. -> HTML string */
export function mdInline(text) { return inline(esc(text)); }

/** Markdown-lite: paragraphs (blank line), line breaks, "- " lists, **bold**, *italic*. Escapes HTML first. */
export function md(text) {
  const blocks = esc(String(text ?? '').replace(/\r\n?/g, '\n')).split(/\n{2,}/);
  return blocks.map((block) => {
    const lines = block.split('\n').filter((l) => l.trim() !== '');
    if (!lines.length) return '';
    if (lines.every((l) => /^\s*[-•]\s+/.test(l))) {
      return `<ul>${lines.map((l) => `<li>${inline(l.replace(/^\s*[-•]\s+/, ''))}</li>`).join('')}</ul>`;
    }
    return `<p>${lines.map(inline).join('<br>')}</p>`;
  }).join('');
}

/** md() as an element: <div class="md">…</div> */
export function mdEl(text, cls = '') {
  const el = h('div', { class: `md ${cls}`.trim() });
  el.innerHTML = md(text);
  return el;
}

// ---------- small widgets ----------
const SPEAKER_SVG = '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path fill="currentColor" d="M4 9.5v5a1 1 0 0 0 1 1h3l4.3 3.6a1 1 0 0 0 1.7-.8V5.7a1 1 0 0 0-1.7-.8L8 8.5H5a1 1 0 0 0-1 1Z"/><path fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" d="M17 9a4.2 4.2 0 0 1 0 6M19.6 6.4a8 8 0 0 1 0 11.2"/></svg>';

/** Tell why nothing is heard. */
export function noSound() { toast('This sound is not on your phone yet. Connect to the internet to hear it.', { ms: 4000 }); }

/**
 * Round speaker button that says Albanian text. Hidden by CSS when the device has no Albanian
 * voice (html.no-sq-voice). opts: {slow, size:'sm'|'md'|'lg', label, onFail: when the clip cannot be loaded}
 */
export function speakerButton(text, { slow = false, size = 'md', label, who = 'a', onFail = noSound } = {}) {
  const btn = h('button', {
    type: 'button',
    class: `speak-btn speak-${size}${slow ? ' speak-slow' : ''}`,
    'aria-label': label || (slow ? 'Listen slowly' : 'Listen'),
    onclick: (e) => {
      e.stopPropagation();
      speak(typeof text === 'function' ? text() : text, { slow, who, onFail });
      btn.classList.remove('is-playing');
      void btn.offsetWidth;
      btn.classList.add('is-playing');
    },
  });
  btn.append(slow ? h('span', { class: 'speak-turtle', 'aria-hidden': 'true' }, '🐢') : fromMarkup(SPEAKER_SVG));
  return btn;
}

/** ★★☆ */
export function stars(n, { max = 3, size = '' } = {}) {
  const el = h('span', { class: `stars ${size}`.trim(), role: 'img', 'aria-label': `${n} of ${max} stars` });
  for (let i = 0; i < max; i++) el.append(h('span', { class: i < n ? 'star on' : 'star', 'aria-hidden': 'true' }, '★'));
  return el;
}

/** Circular progress ring with something in the middle. */
export function ring(fraction, { size = 44, stroke = 5, label = '', center = '' } = {}) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const f = Math.max(0, Math.min(1, fraction || 0));
  const el = h('span', { class: `ring${f >= 1 ? ' full' : ''}`, role: 'img', 'aria-label': label, style: { width: `${size}px`, height: `${size}px` } });
  el.append(fromMarkup(
    `<svg viewBox="0 0 ${size} ${size}" width="${size}" height="${size}" aria-hidden="true">`
    + `<circle class="ring-bg" cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke-width="${stroke}"/>`
    + `<circle class="ring-fg" cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke-width="${stroke}" stroke-linecap="round" `
    + `stroke-dasharray="${c.toFixed(2)}" stroke-dashoffset="${(c * (1 - f)).toFixed(2)}" transform="rotate(-90 ${size / 2} ${size / 2})"/></svg>`));
  el.append(h('span', { class: 'ring-center', 'aria-hidden': 'true' }, center));
  return el;
}

/** Readable text colour (ink or white) for a background colour like '#2a9d8f'. */
export function inkOn(color) {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(String(color || '').trim());
  if (!m) return '#ffffff';
  let hex = m[1];
  if (hex.length === 3) hex = hex.replace(/./g, (c) => c + c);
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return lum > 0.42 ? '#1d1a17' : '#ffffff';
}

/** Only accept plain hex colours from content; anything else falls back. */
export function safeColor(color, fallback = '#e41e20') {
  return /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(String(color || '').trim()) ? String(color).trim() : fallback;
}

// ---------- toast ----------
let toastTimer = null;
export function toast(message, { ms = 2600 } = {}) {
  let host = document.getElementById('toast');
  if (!host) {
    host = h('div', { id: 'toast', class: 'toast', role: 'status', 'aria-live': 'polite' });
    document.body.append(host);
  }
  host.textContent = message;
  host.classList.remove('show');
  void host.offsetWidth;
  host.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => host.classList.remove('show'), ms);
}

/** 'auto' when the learner asked for reduced motion, else 'smooth' — for scrollBy / scrollIntoView. */
export function scrollBehavior() {
  return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';
}

// ---------- bottom sheet ----------
const openSheets = [];
const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** True while any bottom sheet is open. */
export function sheetOpen() { return openSheets.length > 0; }

function setInert(el, on) {
  if (!el) return;
  el.inert = on;
  if (on) el.setAttribute('aria-hidden', 'true'); else el.removeAttribute('aria-hidden');
}

/** Only the top sheet is reachable: the page and any sheet below it are inert, and the page does not scroll. */
function syncModal() {
  const any = openSheets.length > 0;
  setInert(document.getElementById('app'), any);
  openSheets.forEach((s, i) => setInert(s.wrap, i < openSheets.length - 1));
  document.documentElement.classList.toggle('sheet-open', any);
}

/**
 * Bottom sheet. sheet({title, content: Node|Node[], onClose, dismissable = true, className})
 * -> { el, body, close() }
 */
export function sheet({ title = '', content = null, onClose = null, dismissable = true, className = '' } = {}) {
  const previous = document.activeElement;
  let closed = false;
  const body = h('div', { class: 'sheet-body' });
  append(body, content);
  const panel = h('div', { class: `sheet-panel ${className}`.trim(), role: 'dialog', 'aria-modal': 'true', 'aria-label': title || 'Dialog', tabindex: '-1' },
    h('div', { class: 'sheet-head' },
      h('span', { class: 'sheet-grip', 'aria-hidden': 'true' }),
      title ? h('h2', { class: 'sheet-title' }, title) : null,
      dismissable ? h('button', { type: 'button', class: 'icon-btn sheet-close', 'aria-label': 'Close', onclick: () => api.close() }, '✕') : null),
    body);
  const wrap = h('div', { class: 'sheet-wrap', onclick: (e) => { if (e.target === wrap && dismissable) api.close(); } }, panel);

  const onKey = (e) => {
    if (openSheets[openSheets.length - 1] !== api) return;
    if (e.key === 'Escape' && dismissable) { e.stopPropagation(); api.close(); return; }
    if (e.key !== 'Tab') return;
    // keep Tab inside the sheet
    const items = [...panel.querySelectorAll(FOCUSABLE)].filter((el) => el.getClientRects().length > 0);
    const first = items[0], last = items[items.length - 1];
    const at = document.activeElement;
    if (!items.length) { e.preventDefault(); panel.focus({ preventScroll: true }); }
    else if (!panel.contains(at) || at === panel) { e.preventDefault(); (e.shiftKey ? last : first).focus(); }
    else if (e.shiftKey && at === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && at === last) { e.preventDefault(); first.focus(); }
  };
  const api = {
    el: panel,
    wrap,
    body,
    close(result) {
      if (closed) return;
      closed = true;
      openSheets.splice(openSheets.indexOf(api), 1);
      document.removeEventListener('keydown', onKey, true);
      wrap.classList.add('closing');
      wrap.inert = true; // no clicks or focus while it slides away
      setTimeout(() => wrap.remove(), 200);
      syncModal(); // before giving focus back: an inert page cannot take it
      if (previous && previous.focus && document.contains(previous)) previous.focus({ preventScroll: true });
      if (onClose) onClose(result);
    },
  };
  openSheets.push(api);
  document.addEventListener('keydown', onKey, true);
  document.body.append(wrap);
  syncModal();
  requestAnimationFrame(() => { wrap.classList.add('open'); if (!closed) panel.focus({ preventScroll: true }); });
  return api;
}

/** Close every open sheet (the router calls this on navigation). */
export function closeSheets() { for (const s of [...openSheets]) s.close(); }

/** Yes/no question in a sheet. -> Promise<boolean> */
export function confirmDialog({ title = 'Are you sure?', text = '', yes = 'Yes', no = 'Cancel', danger = false, mood = 'thinking' } = {}) {
  return new Promise((resolve) => {
    let answer = false;
    const s = sheet({
      title,
      className: 'sheet-confirm',
      onClose: () => resolve(answer),
      content: [
        h('div', { class: 'confirm-row' }, mascot(mood, 72), h('p', { class: 'confirm-text' }, text)),
        h('div', { class: 'btn-row' },
          h('button', { type: 'button', class: 'btn btn-ghost', onclick: () => s.close() }, no),
          h('button', { type: 'button', class: `btn ${danger ? 'btn-danger' : 'btn-primary'}`, onclick: () => { answer = true; s.close(); } }, yes)),
      ],
    });
  });
}

// ---------- confetti ----------
export function confetti({ count = 120, duration = 2600 } = {}) {
  if (typeof window === 'undefined') return;
  if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const canvas = h('canvas', { class: 'confetti', 'aria-hidden': 'true' });
  document.body.append(canvas);
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const W = window.innerWidth, H = window.innerHeight;
  canvas.width = W * dpr;
  canvas.height = H * dpr;
  const g = canvas.getContext('2d');
  if (!g) { canvas.remove(); return; }
  g.scale(dpr, dpr);
  const colors = ['#e41e20', '#f6b93b', '#1d1a17', '#2a9d8f', '#ffffff', '#ff8a5b'];
  const parts = Array.from({ length: count }, (_, i) => {
    const fromLeft = i % 2 === 0;
    const angle = (fromLeft ? -Math.PI / 3 : (-2 * Math.PI) / 3) + (Math.random() - 0.5) * 0.9;
    const speed = 9 + Math.random() * 9;
    return {
      x: fromLeft ? W * 0.12 : W * 0.88, y: H * 0.72,
      vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed,
      w: 6 + Math.random() * 6, h: 8 + Math.random() * 8,
      rot: Math.random() * 6.28, vr: (Math.random() - 0.5) * 0.4,
      color: colors[i % colors.length], round: i % 5 === 0,
    };
  });
  const t0 = performance.now();
  (function frame(t) {
    const life = (t - t0) / duration;
    if (life >= 1 || !document.body.contains(canvas)) { canvas.remove(); return; }
    g.clearRect(0, 0, W, H);
    g.globalAlpha = life > 0.75 ? Math.max(0, (1 - life) / 0.25) : 1;
    for (const p of parts) {
      p.vy += 0.32; p.vx *= 0.99; p.x += p.vx; p.y += p.vy; p.rot += p.vr;
      g.save();
      g.translate(p.x, p.y);
      g.rotate(p.rot);
      g.fillStyle = p.color;
      if (p.round) { g.beginPath(); g.arc(0, 0, p.w / 2, 0, 6.29); g.fill(); }
      else g.fillRect(-p.w / 2, -p.h / 2, p.w, p.h * (0.4 + 0.6 * Math.abs(Math.cos(p.rot * 2))));
      g.restore();
    }
    requestAnimationFrame(frame);
  })(t0);
}

// ---------- Shqipe the eagle ----------
const EYES = {
  open: '<circle class="sq-eye" cx="48" cy="41" r="5.2"/><circle class="sq-eye" cx="72" cy="41" r="5.2"/><circle class="sq-glint" cx="49.8" cy="39" r="1.7"/><circle class="sq-glint" cx="73.8" cy="39" r="1.7"/>',
  smile: '<path class="sq-line" d="M42.5 42.5q5.5-7.5 11 0"/><path class="sq-line" d="M66.5 42.5q5.5-7.5 11 0"/>',
  up: '<circle class="sq-eye" cx="49.5" cy="39" r="5.2"/><circle class="sq-eye" cx="73.5" cy="39" r="5.2"/><circle class="sq-glint" cx="51.3" cy="37" r="1.7"/><circle class="sq-glint" cx="75.3" cy="37" r="1.7"/>',
  down: '<circle class="sq-eye" cx="48" cy="43.5" r="5"/><circle class="sq-eye" cx="72" cy="43.5" r="5"/><circle class="sq-glint" cx="49" cy="42.4" r="1.4"/><circle class="sq-glint" cx="73" cy="42.4" r="1.4"/>',
};
const BROWS = {
  idle: '<path class="sq-brow" d="M40 31.5q6-3.5 12 0"/><path class="sq-brow" d="M68 31.5q6-3.5 12 0"/>',
  happy: '<path class="sq-brow" d="M40 30q6-4.5 12-1"/><path class="sq-brow" d="M68 29q6-3.5 12 1"/>',
  thinking: '<path class="sq-brow" d="M40 32.5q6-2 12 1"/><path class="sq-brow" d="M68 27.5q6-4 12-1"/>',
  sad: '<path class="sq-brow" d="M40 34q6-5 12-5"/><path class="sq-brow" d="M68 29q6 0 12 5"/>',
};
const BEAK = {
  closed: '<path class="sq-beak" d="M52 48.5q8-5.5 16 0q-2.5 10.5-8 13q-5.5-2.5-8-13z"/><path class="sq-beak-line" d="M54.5 53q5.5 2.5 11 0"/>',
  open: '<path class="sq-mouth" d="M53.5 54q6.5 3 13 0q-1.5 10-6.5 11.5q-5-1.5-6.5-11.5z"/><path class="sq-beak" d="M52 48q8-5.5 16 0q-1 5-8 6.5q-7-1.5-8-6.5z"/>',
};
const WINGS = {
  down: '<ellipse class="sq-wing" cx="27" cy="78" rx="10.5" ry="21" transform="rotate(14 27 78)"/><ellipse class="sq-wing" cx="93" cy="78" rx="10.5" ry="21" transform="rotate(-14 93 78)"/>',
  up: '<g class="sq-wave"><ellipse class="sq-wing" cx="17" cy="52" rx="10.5" ry="21" transform="rotate(-38 17 52)"/></g><g class="sq-wave sq-wave-r"><ellipse class="sq-wing" cx="103" cy="52" rx="10.5" ry="21" transform="rotate(38 103 52)"/></g>',
  chin: '<ellipse class="sq-wing" cx="27" cy="78" rx="10.5" ry="21" transform="rotate(14 27 78)"/><ellipse class="sq-wing" cx="84" cy="67" rx="9.5" ry="19" transform="rotate(58 84 67)"/>',
  droop: '<ellipse class="sq-wing" cx="25" cy="82" rx="10" ry="21" transform="rotate(6 25 82)"/><ellipse class="sq-wing" cx="95" cy="82" rx="10" ry="21" transform="rotate(-6 95 82)"/>',
};
const EXTRA = {
  cheer: '<path class="sq-spark" d="M12 20l2 5 5 2-5 2-2 5-2-5-5-2 5-2z"/><path class="sq-spark" d="M108 14l1.6 4 4 1.6-4 1.6-1.6 4-1.6-4-4-1.6 4-1.6z"/><path class="sq-spark" d="M104 92l1.3 3.2 3.2 1.3-3.2 1.3-1.3 3.2-1.3-3.2-3.2-1.3 3.2-1.3z"/>',
  thinking: '<circle class="sq-dot" cx="100" cy="30" r="2.6"/><circle class="sq-dot" cx="107" cy="21" r="3.6"/><circle class="sq-dot" cx="114" cy="9" r="5"/>',
  sad: '<path class="sq-tear" d="M79 49q3.5 5 0 7.5q-3.5-2.5 0-7.5z"/>',
};
const MOODS = {
  idle: { eyes: 'open', brows: 'idle', beak: 'closed', wings: 'down' },
  happy: { eyes: 'smile', brows: 'happy', beak: 'open', wings: 'down' },
  cheer: { eyes: 'smile', brows: 'happy', beak: 'open', wings: 'up', extra: 'cheer' },
  thinking: { eyes: 'up', brows: 'thinking', beak: 'closed', wings: 'chin', extra: 'thinking' },
  sad: { eyes: 'down', brows: 'sad', beak: 'closed', wings: 'droop', extra: 'sad' },
};

/** Shqipe as SVG markup. mood: 'idle' | 'happy' | 'cheer' | 'thinking' | 'sad' */
export function mascotSVG(mood = 'idle', size = 96) {
  const m = MOODS[mood] || MOODS.idle;
  return `<svg class="shqipe shqipe-${MOODS[mood] ? mood : 'idle'}" viewBox="0 0 120 120" width="${Number(size) || 96}" height="${Number(size) || 96}" role="img" aria-label="Shqipe the eagle">`
    + '<ellipse class="sq-shadow" cx="60" cy="113" rx="26" ry="4"/>'
    + '<path class="sq-foot" d="M45 104h10v6q-5 3-10 0zM65 104h10v6q-5 3-10 0z"/>'
    + '<path class="sq-body" d="M52 100l-8 12 12-5 4 9 4-9 12 5-8-12z"/>'
    + '<g class="sq-bob">'
    + '<ellipse class="sq-body" cx="60" cy="76" rx="31" ry="32"/>'
    + '<path class="sq-belly" d="M60 58c12 0 20 9 20 22s-8 24-20 24-20-11-20-24 8-22 20-22z"/>'
    + '<path class="sq-chev" d="M52 78l8 5 8-5M54 88l6 4 6-4"/>'
    + WINGS[m.wings]
    + '<path class="sq-body" d="M49 17l6-11 5 8 5-8 6 11z"/>'
    + '<circle class="sq-body" cx="60" cy="40" r="27"/>'
    + '<path class="sq-face" d="M60 30c4-6 11-8 16-5 7 4 8 14 4 21-4 8-13 12-20 12s-16-4-20-12c-4-7-3-17 4-21 5-3 12-1 16 5z"/>'
    + '<circle class="sq-cheek" cx="40.5" cy="49" r="4"/><circle class="sq-cheek" cx="79.5" cy="49" r="4"/>'
    + EYES[m.eyes] + BROWS[m.brows] + BEAK[m.beak]
    + '</g>'
    + (m.extra ? EXTRA[m.extra] : '')
    + '</svg>';
}

/** Shqipe as an element. */
export function mascot(mood = 'idle', size = 96) { return fromMarkup(mascotSVG(mood, size)); }

// ---------- rule cards ----------
function ruleTable(table) {
  if (!table || !Array.isArray(table.rows) || !table.rows.length) return null;
  const cell = (tag, text) => { const c = h(tag); c.innerHTML = mdInline(text); return c; };
  const t = h('table', { class: 'rule-table' });
  if (Array.isArray(table.headers) && table.headers.length) {
    t.append(h('thead', null, h('tr', null, table.headers.map((x) => cell('th', x)))));
  }
  t.append(h('tbody', null, table.rows.map((row) => h('tr', null, [].concat(row).map((x) => cell('td', x))))));
  return h('div', { class: 'table-scroll', tabindex: '0', role: 'group', 'aria-label': 'Table' }, t);
}

function ruleExamples(examples) {
  if (!Array.isArray(examples) || !examples.length) return null;
  return h('ul', { class: 'examples' }, examples.filter((e) => e && e.sq).map((e) =>
    h('li', { class: 'example' },
      speakerButton(e.sq, { size: 'sm', label: `Listen: ${e.sq}` }),
      h('div', { class: 'example-text' },
        h('span', { class: 'example-sq', lang: 'sq' }, e.sq),
        h('span', { class: 'example-en' }, e.en || ''),
        e.note ? h('span', { class: 'example-note' }, e.note) : null))));
}

export function ruleSection(section) {
  const el = h('section', { class: 'rule-section' });
  if (section.heading) el.append(h('h3', { class: 'rule-heading' }, section.heading));
  if (section.body) el.append(mdEl(section.body));
  append(el, [ruleTable(section.table), ruleExamples(section.examples)]);
  return el;
}

export function ruleTip(tip) {
  if (!tip) return null;
  return h('aside', { class: 'tip' }, h('span', { class: 'tip-icon', 'aria-hidden': 'true' }, '💡'), mdEl(tip, 'tip-text'));
}

/** The whole rule of a lesson as one scrollable card (bottom sheet, grammar book). */
export function ruleCard(rule, { heading = true } = {}) {
  const el = h('article', { class: 'rule-card' });
  if (!rule) return el;
  if (heading && rule.title) el.append(h('h2', { class: 'rule-title' }, rule.title));
  if (rule.intro) el.append(mdEl(rule.intro, 'rule-intro'));
  for (const s of rule.sections || []) el.append(ruleSection(s));
  append(el, ruleTip(rule.tip));
  return el;
}

/** Tap feedback shared by screens. */
export function tap() { sfx.tap(); }

/** Small footer with the running app version (see version.js). */
export function versionFooter() {
  const v = (typeof self !== 'undefined' && self.SHQIPE_VERSION) || 'dev';
  return h('p', { class: 'app-version' }, `Shqipe v${v}`);
}
