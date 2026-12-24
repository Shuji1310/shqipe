// Home: the road map across Albania and Kosovo.
import * as store from '../store.js';
import { units, getLesson, getUnit } from '../content.js';
import { h, mascot, ring, toast, safeColor, inkOn, versionFooter } from '../ui.js';
import { navigate } from '../main.js';
import { openReminders, reminderTodo } from '../reminders.js';

const ROW = 132;      // vertical distance between stops (px)
const TOP = 96;       // room above the first stop (Shqipe perches there)
const BOTTOM = 150;   // room for the finish flag

function greeting() {
  const hour = new Date().getHours();
  if (hour < 12) return ['Mirëmëngjes!', 'Good morning'];
  if (hour < 18) return ['Mirëdita!', 'Good afternoon'];
  return ['Mirëmbrëma!', 'Good evening'];
}

function stopX(i) { return 50 + 27 * Math.sin(i * 1.15 + 0.5); }

function unitState(u) {
  if (u.missing) return 'soon';
  if (store.isUnitPassed(u.id)) return 'passed';
  return store.isUnitUnlocked(u.id) ? 'open' : 'locked';
}

function unitStars(u) {
  return (u.lessons || []).reduce((sum, l) => sum + store.lessonStars(l.id), 0);
}

function continueTarget() {
  const step = store.nextStep();
  const fresh = store.getState().xp === 0;
  if (step.type === 'lesson') {
    const found = getLesson(step.lessonId);
    return {
      unitId: step.unitId,
      kicker: fresh ? 'Your trip starts in' : 'Next stop',
      line: found ? `${found.unit.place} · Lesson ${found.index + 1}: ${found.lesson.title}` : '',
      label: fresh ? 'Start the trip' : 'Continue',
      go: () => navigate(`#/lesson/${step.lessonId}`),
    };
  }
  if (step.type === 'checkpoint') {
    const u = getUnit(step.unitId);
    return {
      unitId: step.unitId,
      kicker: 'Ready for the checkpoint',
      line: u ? `${u.place} · pass it to collect the postcard` : '',
      label: 'Take the checkpoint',
      go: () => navigate(`#/checkpoint/${step.unitId}`),
    };
  }
  if (step.type === 'soon') {
    const u = getUnit(step.unitId);
    return {
      unitId: step.unitId,
      kicker: 'Road works ahead',
      line: `${u ? u.place : 'The next stop'} is still being mapped. Keep your words fresh meanwhile.`,
      label: 'Review what you know',
      go: () => navigate('#/review'),
    };
  }
  return {
    unitId: null,
    kicker: 'Urime! You reached the sea',
    line: 'Every stop is done. Review keeps it all alive.',
    label: 'Review',
    go: () => navigate('#/review'),
  };
}

function header() {
  const s = store.streak();
  const goal = store.dailyGoal();
  const xp = store.getState().xp;
  return h('header', { class: 'home-top' },
    h('div', { class: 'brand' },
      h('span', { class: 'brand-mark' }, mascot('idle', 40)),
      h('span', { class: 'brand-name' }, 'Shqipe')),
    h('button', {
      type: 'button', class: 'stats',
      'aria-label': `Streak ${s.current} ${s.current === 1 ? 'day' : 'days'}, ${xp} XP, today ${goal.today} of ${goal.target} XP. Open profile`,
      onclick: () => navigate('#/profile'),
    },
      h('span', { class: `stat stat-streak${s.doneToday ? ' lit' : ''}` }, h('span', { class: 'stat-icon', 'aria-hidden': 'true' }, '🔥'), String(s.current)),
      h('span', { class: 'stat stat-xp' }, h('span', { class: 'stat-icon', 'aria-hidden': 'true' }, '⚡'), String(xp)),
      ring(goal.target ? goal.today / goal.target : 0, { size: 40, stroke: 5, center: goal.today >= goal.target ? '✓' : '🎯', label: '' })));
}

/** Today's steps as rows: what is done, what is now, what comes after. */
function planRows(plan, target) {
  return plan.map((s) => {
    if (s.kind === 'review') {
      const n = Math.min(s.due, 15);
      return {
        done: s.done, title: s.done ? 'Review done' : s.due ? `Review ${n} ${n === 1 ? 'card' : 'cards'}` : 'Review the new words',
        sub: s.done ? 'Fresh in your memory' : 'Words and mistakes, before you forget them',
        label: 'Start review', go: () => navigate('#/review'),
      };
    }
    return s.done
      ? { done: true, title: 'New lesson done', sub: store.streak().doneToday ? 'Your streak is safe' : '' }
      : { done: false, title: s.step.type === 'checkpoint' ? 'Take the checkpoint' : 'Learn something new', sub: target.line, label: target.label, go: target.go };
  });
}

function streakLine() {
  const s = store.streak();
  const days = `${s.current}-day streak`;
  if (s.doneToday) return `🔥 ${days} · safe for today`;
  return s.current ? `🔥 ${days} · practise today to keep it` : '🔥 Practise today to start a streak';
}

function hero(target) {
  const [sq, en] = greeting();
  const goal = store.dailyGoal();
  const pct = Math.min(100, Math.round((goal.today / (goal.target || 1)) * 100));
  const rows = planRows(store.todayPlan(), target);
  const now = rows.find((r) => !r.done);
  const main = now ? { label: now.label, go: now.go } : { label: 'Keep going', go: target.go };
  return h('section', { class: 'hero' },
    h('div', { class: 'hero-greet' },
      h('span', { class: 'hero-sq', lang: 'sq' }, sq),
      h('span', { class: 'hero-en' }, en)),
    h('h2', { class: 'hero-kicker' }, now ? 'Your plan for today' : 'All done for today — të lumtë!'),
    h('ol', { class: 'day-plan' }, rows.map((r, i) => h('li', { class: `today-row${r.done ? ' done' : ''}${r === now ? ' now' : ''}` },
      h('span', { class: 'today-num', 'aria-hidden': 'true' }, r.done ? '✓' : String(i + 1)),
      h('span', { class: 'today-text' },
        h('span', { class: 'today-title' }, r.title, r.done ? h('span', { class: 'sr-only' }, ' (done)') : null),
        r.sub ? h('span', { class: 'today-sub' }, r.sub) : null)))),
    h('button', { type: 'button', class: 'btn btn-hero btn-wide', onclick: main.go }, main.label, h('span', { 'aria-hidden': 'true' }, ' →')),
    h('p', { class: 'hero-streak' }, streakLine()),
    h('div', { class: 'hero-goal' },
      h('div', { class: 'hero-goal-bar', role: 'img', 'aria-label': `Daily goal: ${goal.today} of ${goal.target} XP` }, h('span', { style: { width: `${pct}%` } })),
      h('span', { class: 'hero-goal-text' }, goal.today >= goal.target ? `Goal reached · ${goal.today} XP` : `Today ${goal.today} / ${goal.target} XP`)));
}

function shortcuts() {
  const link = (hash, icon, label, cls = '') => h('a', { class: `pill ${cls}`.trim(), href: hash }, h('span', { 'aria-hidden': 'true' }, icon), label);
  return h('div', { class: 'pill-row' },
    !reminderTodo() && (store.settings().reminder || store.getFlag('reminderSeen')) ? null
      : h('button', { type: 'button', class: 'pill pill-due', onclick: openReminders }, h('span', { 'aria-hidden': 'true' }, '🔔'), reminderTodo() ? 'Finish your reminder' : 'Remind me daily'),
    link('#/speak', '🎤', 'Speaking'),
    link('#/verbs', '🔧', 'Verbs'),
    link('#/alphabet', '🔤', 'Alphabet'),
    link('#/phrasebook', '🧳', 'Phrasebook'),
    link('#/game', '⚡', 'Speed match'));
}

function roadMap(list, currentId) {
  const n = list.length;
  const height = TOP + Math.max(0, n - 1) * ROW + BOTTOM;
  const pts = list.map((u, i) => ({ x: stopX(i), y: TOP + i * ROW }));
  const seg = (a, b) => `M${a.x.toFixed(1)} ${a.y}C${a.x.toFixed(1)} ${a.y + ROW * 0.55} ${b.x.toFixed(1)} ${b.y - ROW * 0.55} ${b.x.toFixed(1)} ${b.y}`;

  const svgNS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(svgNS, 'svg');
  svg.setAttribute('class', 'road');
  svg.setAttribute('viewBox', `0 0 100 ${height}`);
  svg.setAttribute('preserveAspectRatio', 'none');
  svg.setAttribute('aria-hidden', 'true');
  const path = (d, cls) => { const p = document.createElementNS(svgNS, 'path'); p.setAttribute('d', d); p.setAttribute('class', cls); svg.append(p); };
  const end = { x: 50, y: height - 64 };
  const segments = pts.slice(0, -1).map((p, i) => ({ d: seg(p, pts[i + 1]), done: unitState(list[i]) === 'passed' }));
  if (n) segments.push({ d: `M${pts[n - 1].x.toFixed(1)} ${pts[n - 1].y}C${pts[n - 1].x.toFixed(1)} ${pts[n - 1].y + 50} ${end.x} ${end.y - 50} ${end.x} ${end.y}`, done: unitState(list[n - 1]) === 'passed' });
  for (const s of segments) path(s.d, 'road-edge');
  for (const s of segments) path(s.d, 'road-bed');
  for (const s of segments) path(s.d, s.done ? 'road-line done' : 'road-line');

  const map = h('div', { class: 'map', style: { height: `${height}px` } }, svg);

  list.forEach((u, i) => {
    const state = unitState(u);
    const p = pts[i];
    const color = safeColor(u.color);
    const right = p.x < 50; // label goes to the roomier side
    const total = (u.lessons || []).length * 3;
    const got = unitStars(u);
    const isCurrent = u.id === currentId;
    const open = () => {
      if (state === 'soon') { toast(`Shqipe is still mapping ${u.place} — coming soon.`); return; }
      navigate(`#/unit/${u.id}`);
    };
    const status = state === 'soon' ? 'coming soon' : state === 'locked' ? 'locked' : state === 'passed' ? 'postcard collected' : 'open';

    const btn = h('button', {
      type: 'button',
      class: `stop stop-${state}${isCurrent ? ' stop-current' : ''}`,
      style: { left: `${p.x}%`, top: `${p.y}px`, '--unit': color, '--unit-ink': inkOn(color) },
      'aria-label': `Stop ${i + 1}: ${u.place}, ${u.title}. ${status}${total && state !== 'soon' ? `, ${got} of ${total} stars` : ''}`,
      onclick: open,
    },
      h('span', { class: 'stop-emoji', 'aria-hidden': 'true' }, u.emoji || '📍'),
      state === 'passed' ? h('span', { class: 'stop-badge badge-done', 'aria-hidden': 'true' }, '✓') : null,
      state === 'locked' ? h('span', { class: 'stop-badge badge-lock', 'aria-hidden': 'true' }, '🔒') : null);

    const label = h('div', {
      class: `stop-label ${right ? 'at-right' : 'at-left'} label-${state}`,
      style: right
        ? { top: `${p.y}px`, left: `calc(${p.x}% + 50px)`, right: '0' }
        : { top: `${p.y}px`, right: `calc(${100 - p.x}% + 50px)`, left: '0' },
      'aria-hidden': 'true',
      onclick: open,
    },
      h('span', { class: 'stop-num' }, `${String(i + 1).padStart(2, '0')}${u.cefr ? ` · ${u.cefr}` : ''}`),
      h('span', { class: 'stop-place' }, u.place),
      h('span', { class: 'stop-title' }, state === 'soon' ? 'coming soon' : u.title),
      state !== 'soon' && state !== 'locked' && total
        ? h('span', { class: 'stop-stars' }, h('span', { class: 'star on' }, '★'), ` ${got}/${total}`)
        : null);

    map.append(btn, label);
    if (isCurrent) {
      map.append(h('div', { class: 'map-eagle', style: { left: `${p.x}%`, top: `${p.y - 34}px` }, 'aria-hidden': 'true' }, mascot('idle', 62)));
    }
  });

  map.append(h('div', { class: 'finish', style: { top: `${end.y}px` } },
    h('span', { class: 'finish-flag', 'aria-hidden': 'true' }, '🏁'),
    h('span', { class: 'finish-sq', lang: 'sq' }, 'Rrugë të mbarë!'),
    h('span', { class: 'finish-en' }, 'Have a good trip — level A2 waits here')));
  return map;
}

export default {
  render(container) {
    const list = units();
    const target = continueTarget();
    const passed = list.filter((u) => store.isUnitPassed(u.id)).length;
    container.append(
      header(),
      hero(target),
      shortcuts(),
      h('div', { class: 'map-head' },
        h('h1', { class: 'map-title' }, 'The journey'),
        h('span', { class: 'map-count' }, `${passed} / ${list.length} postcards`)),
      roadMap(list, target.unitId),
      versionFooter());
  },
};
