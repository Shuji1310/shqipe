# Shqipe — build contract

Read `../PLAN.md` first for the product. This file is the contract between app code and content. Do not change it; if something is impossible, follow the closest reading and report it.

## Stack
- Plain HTML + CSS + ES modules. **No build step, no npm dependencies, no CDN, no web fonts from the network.** Everything must work offline.
- Served statically (`node server.mjs` → http://localhost:5173). All paths relative (must also work from a sub-path such as `/user/repo/`).
- Phone first (360–430 px wide, touch). Must still look fine on desktop (centre a max 480 px column).
- State in `localStorage` under the single key `shqipe.v1`.

## Files
```
index.html
manifest.webmanifest, sw.js, icons/        (extras agent)
server.mjs                                  (core agent; tiny static server, port from PORT env or 5173)
css/app.css                                 (core) ; css/extras.css (extras)
js/main.js      boot + hash router          (core)
js/store.js     state, XP, streak, SRS      (core)
js/content.js   loads content JSON          (core)
js/audio.js     speech + sound effects      (core)
js/ui.js        DOM helpers, mascot SVG, confetti, markdown-lite (core)
js/check.js     answer checking             (core)
js/exercises.js renders the 7 exercise types (core)
js/screens/home.js, lesson.js, unit.js      (core)
js/screens/review.js, grammar.js, words.js, alphabet.js, story.js, game.js, profile.js, phrasebook.js (extras)
content/index.json                          list of unit files (exists)
content/units/u01.json … u12.json           (content agents)
content/alphabet.json, content/phrasebook.json (content agent)
tools/validate.mjs                          content validator (exists)
```

## Router (hash based)
`#/` home map · `#/unit/u03` unit page · `#/lesson/u03l2` · `#/checkpoint/u03` · `#/story/u03` · `#/review` · `#/grammar` · `#/grammar/u03l2` · `#/words` · `#/alphabet` · `#/phrasebook` · `#/game` · `#/profile`

`js/main.js` exports `registerScreen(name, {render(container, params), destroy?()})` and `navigate(hash)`. Core registers its screens; `js/screens/extras.js` (extras agent) imports and registers the rest. `main.js` does `import('./screens/extras.js').catch(()=>{})` so the core works alone. Bottom tab bar: Journey · Review · Grammar · Words · Me. Tab bar hidden inside lessons.

## Store API (`js/store.js`) — extras depend on these exports
```
getState()                         whole state object (read only by convention)
save()
onChange(fn)
isLessonDone(lessonId) / lessonStars(lessonId)  (0-3)
isUnitUnlocked(unitId) / isUnitPassed(unitId)
completeLesson(lessonId, {correct, total, mistakes})  -> {xp, stars, newAchievements}
completeCheckpoint(unitId, {correct,total})  (pass at >= 80 %)
completeStory(unitId)
addXp(n, reason)
streak()  -> {current, best, doneToday}
dailyGoal() -> {target, today}
srsItems()  -> [{id, kind:'word'|'exercise', ref, due, box}]   ref = vocab item or exercise object
srsDue()    -> items due now
srsAnswer(id, correct)
knownWords() -> vocab items of completed lessons (with unitId, lessonId)
achievements() -> [{id,title,desc,emoji,earned}]
settings() / setSetting(key, value)   keys: theme('light'|'dark'|'auto'), sound(bool), audioSpeed(number), dailyTarget(number)
exportData() -> string ; importData(string) ; resetAll()
```
SRS: Leitner boxes 1–5 with intervals 0, 1, 3, 7, 21 days. Finishing a lesson adds its vocab at box 1; an exercise answered wrong in a lesson is added as kind `exercise`.
Unlocking: unit 1 open; a unit opens when the previous checkpoint is passed. Lessons inside a unit open in order. Checkpoint of a locked unit can be taken as "test out". Story opens after lesson 2 of the unit.
XP: 10 per lesson + 1 per first-try correct answer, 20 checkpoint, 8 story, 1 per review answer.

## Exercises API (`js/exercises.js`)
`renderExercise(container, exercise, {onAnswer(result)})` where result = `{correct:boolean, almost?:string, given:string}`; it renders the prompt, the input UI and a Check button, and after checking shows the feedback sheet (correct answer, `explain`, Continue). `runSession(container, exercises, {title, onFinish({correct,total,mistakes})})` runs a whole queue with a progress bar, re-queues wrong ones at the end (once each), and is reused by lessons, checkpoints, review and stories.
If the device has no Albanian voice (`audio.canSpeak()` false) `listen` exercises are converted to `type` (sq → en) automatically.

## Content format — `content/units/uNN.json`
```jsonc
{
  "id": "u03",
  "place": "Shkodër",
  "title": "Things around you",
  "subtitle": "Gender and the definite ending",
  "emoji": "🏰",
  "color": "#2a9d8f",                 // any strong colour, used for the unit's map stop
  "cefr": "A1",
  "culture": { "title": "Rozafa Castle", "emoji": "🏰", "text": "3–5 sentences in English, true facts only." },
  "lessons": [
    {
      "id": "u03l1",
      "title": "Masculine or feminine?",
      "goal": "One sentence: what the learner can do after this lesson.",
      "rule": {
        "title": "Every noun has a gender",
        "intro": "2–4 plain sentences.",
        "sections": [
          {
            "heading": "How to tell",
            "body": "Plain English. **bold** and *italic* allowed, \\n\\n for paragraphs. No HTML.",
            "table": { "headers": ["Ending", "Gender", "Example"], "rows": [["consonant", "masculine", "libër"]] },
            "examples": [ { "sq": "një libër", "en": "a book", "note": "optional" } ]
          }
        ],
        "tip": "optional memory trick or common mistake"
      },
      "vocab": [
        { "sq": "libër", "en": "book", "gender": "m", "pron": "LEE-buhr", "emoji": "📕", "note": "optional" }
      ],
      "exercises": [ /* 14 exercises, see below */ ]
    }
  ],
  "story": {
    "title": "At the café",
    "intro": "one English line setting the scene",
    "lines": [ { "speaker": "Arta", "sq": "Mirëdita!", "en": "Good afternoon!" } ],
    "questions": [ /* 3–4 exercises of type mcq or truefalse */ ]
  },
  "checkpoint": { "exercises": [ /* 16 exercises mixing all lessons of the unit */ ] }
}
```
`table`, `examples`, `tip`, `note`, `pron`, `emoji` are optional. `gender` is `"m"`, `"f"`, `"n"` or omitted for non-nouns. `en` for verbs starts with "to " only when the `sq` form is the dictionary (1st person singular) form, e.g. `"sq":"punoj","en":"to work (I work)"`.

### Exercise types (every exercise except `match` needs a non-empty `explain`: 1–2 sentences saying WHY, naming the rule)
```jsonc
{ "type": "mcq", "prompt": "How do you say “thank you”?", "sq": "optional Albanian text shown big and spoken", "options": ["Faleminderit", "Mirëmëngjes", "Po"], "answer": 0, "explain": "…" }
{ "type": "bank", "direction": "en2sq", "prompt": "I am a student.", "answer": "Unë jam student", "distractors": ["je", "është", "studente"], "explain": "…" }
{ "type": "type", "direction": "en2sq", "prompt": "Good morning", "answers": ["Mirëmëngjes"], "explain": "…" }
{ "type": "fill", "sentence": "Unë ___ nga Belgjika.", "en": "I am from Belgium.", "options": ["jam", "je", "është"], "answer": 0, "explain": "…" }
{ "type": "match", "pairs": [ { "sq": "po", "en": "yes" }, { "sq": "jo", "en": "no" } ] }
{ "type": "listen", "sq": "Si je?", "en": "How are you?", "explain": "…" }
{ "type": "truefalse", "statement": "Nouns ending in -ë are usually feminine.", "answer": true, "explain": "…" }
```
Rules:
- `mcq`/`fill`: 3 or 4 options, `answer` is the 0-based index, **exactly one option may be correct**. Vary the position of the right answer.
- `bank`: `direction` `en2sq` or `sq2en`; `prompt` is in the source language, `answer` in the target language **without final punctuation**; tokens are split on spaces. 2–4 `distractors` (single words) that must not allow a second correct sentence.
- `bank` may carry `"alts": ["…"]`: other word orders of the same tokens that are equally correct; the checker accepts them.
- `type`: `answers` lists every reasonable correct translation (with and without the subject pronoun, common synonyms). Checking ignores case, final punctuation and missing ë/ç diacritics. Keep typed answers short (≤ 5 words).
- `fill`: exactly one `___` in `sentence`.
- `match`: 4 or 5 pairs, all `sq` and all `en` distinct.
- `listen`: `sq` ≤ 6 words; the learner types what they hear.
- Lesson: exactly 14 exercises, at least 5 different types, at most 2 `match`, at most 2 `truefalse`, at least 2 `bank`, at least 2 `type`, at least 1 `listen`. Order easy → hard: recognition first (mcq, match), production last (type, bank en2sq).
- Checkpoint: exactly 16 exercises, no `match`.
- 4 lessons per unit; 7–10 vocab items per lesson; every vocab word must appear in at least 2 exercises of that lesson.
- Exercises may only use words taught in this unit or earlier units' obvious basics (see syllabus), plus words visibly glossed in the prompt.

## Language standard
- Standard Albanian (gjuha letrare). Always write ë and ç. Kosovo/Gheg variants only as notes.
- English explanations: plain, short, friendly, no linguistics jargon without a gloss. Learner may know nothing about cases — explain from scratch.
- Correctness beats coverage. If unsure about a form, choose a different, safe example.
- Names to reuse in examples: Arta, Besa, Drita, Teuta (f); Agim, Dritan, Genti, Luan (m).

## Look and feel
- Not a Duolingo clone. Warm paper background (#fbf6ee), ink text (#1d1a17), Albanian red (#e41e20) as the main accent, plus each unit's own colour. Dark theme: deep charcoal (#17151a).
- Chunky rounded cards with a hard 0/4px "pressed" shadow, big tap targets (≥ 48 px), system font stack with a rounded/display feel for headings (`ui-rounded, "SF Pro Rounded", "Nunito", system-ui`).
- The home screen is a winding road map going down the page; each stop is a place with its emoji, name and stars. Shqipe the eagle (inline SVG, friendly, simple shapes) sits at the current stop and reacts (happy / thinking / cheering) in lessons.
- Motion: small bounces on tap, progress bar fills, confetti on lesson finish, shake on wrong. Respect `prefers-reduced-motion`.
- Sound effects generated with WebAudio (no audio files). Speech via `speechSynthesis` with an `sq` voice.

## Added later (v1.9)
- Exercise type `speak` `{type:'speak', sq, en}` is made at run time (`js/speaking.js`), never written in content files. It is passed or skipped, never marked wrong. Matching rules: `js/speech-match.js`.
- `content/verbs.json`: verb trainer. Six forms per row (unë, ti, ai/ajo, ne, ju, ata/ato); `subj` is the form after *të*.
