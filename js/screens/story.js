// Story: a short dialogue as chat bubbles, then comprehension questions. #/story/uXX
import * as store from '../store.js';
import { getUnit } from '../content.js';
import { h, clear, mascot, speakerButton, noSound, confetti, safeColor, inkOn, scrollBehavior } from '../ui.js';
import { runSession } from '../exercises.js';
import { speak, stopSpeaking, canSpeak, isSpeaking, sfx } from '../audio.js';

const MALE = ['Agim', 'Dritan', 'Genti', 'Luan', 'Tom', 'Kamerieri', 'Shitësi'];
const whoOf = (line) => (MALE.includes(line && line.speaker) ? 'i' : 'a');
import { navigate, leaveTo } from '../main.js';

const VOICES = ['#fff1cc', '#d9ecf7', '#e3f3d8', '#f6dcec']; // bubble tints per speaker (light theme)

let active = null;   // running question session
let token = 0;       // cancels "play all" and pending timers on leave

function blocked(container, title, text, href, label) {
  container.append(h('div', { class: 'empty-state' },
    mascot('thinking', 120), h('h1', null, title), h('p', null, text),
    h('a', { class: 'btn btn-primary', href }, label)));
}

/** Resolves when the phone has finished saying the current line (or after a safety limit). */
function speechDone(mine) {
  return new Promise((resolve) => {
    let waited = 0;
    const timer = setInterval(() => {
      waited += 150;
      const busy = isSpeaking();
      if (mine !== token || (!busy && waited >= 600) || waited > 20000) { clearInterval(timer); resolve(); }
    }, 150);
  });
}

function finish(container, unit, result) {
  const outcome = store.completeStory(unit.id);
  const toUnit = () => leaveTo(`#/unit/${unit.id}`);
  clear(container).append(h('div', { class: 'results' },
    h('div', { class: 'results-top' },
      mascot('cheer', 132),
      h('h1', { class: 'results-title', lang: 'sq' }, 'Bukur!'),
      h('p', { class: 'results-sub' }, outcome.first
        ? `You followed a whole conversation in Albanian — “${unit.story.title || 'the story'}” is done.`
        : 'Read again. Every pass makes it sound more natural.')),
    h('div', { class: 'tiles' },
      h('div', { class: 'tile tile-xp' }, h('span', { class: 'tile-value' }, `+${outcome.xp}`), h('span', { class: 'tile-label' }, 'XP')),
      h('div', { class: 'tile' }, h('span', { class: 'tile-value' }, result && result.total ? `${result.correct}/${result.total}` : '✓'), h('span', { class: 'tile-label' }, result && result.total ? 'first try' : 'read')),
      h('div', { class: 'tile' }, h('span', { class: 'tile-value' }, String((unit.story.lines || []).length)), h('span', { class: 'tile-label' }, 'lines'))),
    outcome.newAchievements && outcome.newAchievements.length ? h('div', { class: 'earned' }, outcome.newAchievements.map((a) => h('div', { class: 'earned-chip' },
      h('span', { class: 'earned-emoji', 'aria-hidden': 'true' }, a.emoji),
      h('span', null, h('strong', null, a.title), h('span', { class: 'earned-desc' }, a.desc))))) : null,
    h('div', { class: 'results-foot' },
      h('button', { type: 'button', class: 'btn btn-ghost', onclick: () => navigate(`#/story/${unit.id}`) }, 'Read again'),
      h('button', { type: 'button', class: 'btn btn-primary btn-grow', onclick: toUnit }, 'Continue'))));
  window.scrollTo(0, 0);
  sfx.finish();
  confetti();
}

export default {
  tabbar: false,
  render(container, params) {
    const unit = getUnit(params.id);
    const story = unit && !unit.missing ? unit.story : null;
    const lines = story && Array.isArray(story.lines) ? story.lines.filter((l) => l && l.sq) : [];
    if (!unit || !lines.length) return blocked(container, 'No story here yet', 'This stop has no story on the map (yet).', '#/', 'Back to the journey');
    if (!store.isStoryUnlocked(unit.id)) {
      return blocked(container, 'Still locked', store.isUnitUnlocked(unit.id) ? 'The story opens after lesson 2 of this stop.' : 'Reach this stop first — the story waits there.', `#/unit/${unit.id}`, 'Go back');
    }

    const mine = ++token;
    const color = safeColor(unit.color);
    container.classList.add('is-session');
    container.style.setProperty('--unit', color);
    container.style.setProperty('--unit-ink', inkOn(color));
    const toUnit = () => leaveTo(`#/unit/${unit.id}`);
    const questions = Array.isArray(story.questions) ? story.questions.filter((q) => q && q.type) : [];
    const speakers = [...new Set(lines.map((l) => l.speaker || ''))];

    let shown = store.isStoryDone(unit.id) ? lines.length : 1;
    let playing = false;
    const chat = h('ol', { class: 'st-chat' });
    const stage = h('div', { class: 'pager-stage st-stage' },
      h('div', { class: 'st-intro' },
        h('span', { class: 'unit-tag' }, h('span', { 'aria-hidden': 'true' }, unit.emoji || '📍'), ` ${unit.place} · Story`),
        h('h1', { class: 'st-title' }, story.title || 'A short dialogue'),
        story.intro ? h('p', { class: 'st-scene' }, story.intro) : null,
        h('p', { class: 'st-hint' }, 'Tap a bubble to see the English.')),
      chat);
    const nextBtn = h('button', { type: 'button', class: 'btn btn-primary btn-grow' });
    const allBtn = h('button', { type: 'button', class: 'btn btn-ghost st-all' }, 'Show all');
    const playBtn = h('button', { type: 'button', class: 'rule-btn st-play', 'aria-pressed': 'false' }, '▶ Play all');
    const rows = [];

    const bubble = (line) => {
      const who = Math.max(0, speakers.indexOf(line.speaker || ''));
      const en = h('span', { class: 'st-en', hidden: true }, line.en || '');
      const b = h('button', {
        type: 'button', class: 'st-bubble', 'aria-expanded': 'false',
        onclick: () => { en.hidden = !en.hidden; b.setAttribute('aria-expanded', String(!en.hidden)); },
      },
        line.speaker ? h('span', { class: 'st-who' }, line.speaker) : null,
        h('span', { class: 'st-sq', lang: 'sq' }, line.sq),
        line.en ? en : null);
      return h('li', { class: `st-row ${who % 2 ? 'at-right' : 'at-left'}`, style: { '--tint': VOICES[who % VOICES.length] } },
        b, speakerButton(line.sq, { size: 'sm', label: `Listen: ${line.sq}`, who: whoOf(line) }));
    };

    function sync(scroll = true) {
      while (rows.length < shown && rows.length < lines.length) {
        const row = bubble(lines[rows.length]);
        rows.push(row);
        chat.append(row);
      }
      const done = shown >= lines.length;
      nextBtn.textContent = !done ? 'Next line' : questions.length ? `Answer ${questions.length} ${questions.length === 1 ? 'question' : 'questions'}` : 'Finish the story';
      allBtn.hidden = done;
      if (scroll && rows.length) requestAnimationFrame(() => { stage.scrollTop = stage.scrollHeight; });
    }

    function stopPlay() {
      playing = false;
      playBtn.textContent = '▶ Play all';
      playBtn.setAttribute('aria-pressed', 'false');
      for (const r of rows) r.classList.remove('is-speaking');
      stopSpeaking();
    }

    async function playAll() {
      if (playing) { stopPlay(); return; }
      playing = true;
      playBtn.textContent = '⏸ Stop';
      playBtn.setAttribute('aria-pressed', 'true');
      for (let i = 0; i < lines.length && playing && mine === token; i++) {
        if (shown < i + 1) { shown = i + 1; sync(false); }
        const row = rows[i];
        for (const r of rows) r.classList.toggle('is-speaking', r === row);
        row.scrollIntoView({ block: 'center', behavior: scrollBehavior() });
        if (!speak(lines[i].sq, { who: whoOf(lines[i]), onFail: () => { stopPlay(); noSound(); } })) break;
        await speechDone(mine);
        if (playing && mine === token) await new Promise((r) => setTimeout(r, 350));
      }
      if (mine === token) { stopPlay(); sync(false); }
    }

    function startQuestions() {
      stopPlay();
      if (!questions.length) { finish(container, unit, null); return; }
      active = runSession(container, questions, {
        title: story.title || 'Story',
        onQuit: toUnit,
        onFinish: (result) => { active = null; finish(container, unit, result); },
      });
    }

    nextBtn.addEventListener('click', () => {
      if (shown >= lines.length) { startQuestions(); return; }
      if (playing) stopPlay();
      shown += 1;
      sync();
      sfx.tap();
      speak(lines[shown - 1].sq, { auto: true, who: whoOf(lines[shown - 1]) });
    });
    allBtn.addEventListener('click', () => { if (playing) stopPlay(); shown = lines.length; sync(false); });
    playBtn.addEventListener('click', playAll);

    container.append(h('div', { class: 'pager st' },
      h('header', { class: 'session-head' },
        h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Close', onclick: toUnit }, '✕'),
        h('span', { class: 'st-head-title' }, 'Story'),
        canSpeak() ? playBtn : null),
      stage,
      h('footer', { class: 'pager-foot' }, allBtn, nextBtn)));
    sync(false);
    if (shown === 1) speak(lines[0].sq, { auto: true, who: whoOf(lines[0]) });
  },
  canLeave: () => (active ? active.canLeave() : true),
  destroy() {
    token += 1;
    stopSpeaking();
    if (active) { active.destroy(); active = null; }
  },
};
