# Shqipe — learn Albanian (plan & features)

A phone app (installable web app, works offline) that teaches Albanian from zero to A2.
Mascot: **Shqipe**, a small eagle. The course is a **road trip across Albania and Kosovo** — every unit is a real place.

## What makes it better than Duolingo
1. **Rules are explained first.** Every lesson opens with a short rule card (tables + examples) before any exercise.
2. **Every mistake is explained.** Wrong answers show *why*, with a link back to the rule.
3. **No hearts, no paywall, no ads.** Mistakes come back at the end of the lesson until you get them right.
4. **Smart review.** Spaced repetition of words and of the exact exercises you got wrong.
5. **Grammar book + dictionary** you can open any time, built from what you have unlocked.
6. **Real culture.** Each place unlocks a culture card and a short story/dialogue.
7. **Works offline**, progress is stored on the phone, with backup export/import.

## Features
- Journey map: 12 places, 4 lessons + story + checkpoint each (~50 lessons, ~750 exercises)
- Rule cards with tables, examples, tips and audio
- 7 exercise types: multiple choice, build the sentence (word bank), type the translation, fill the gap, match pairs, listen and write, true/false about a rule
- Forgiving typing: missing ë/ç is accepted with a reminder; on-screen ë ç keys
- Audio through the phone's Albanian voice (falls back gracefully when the phone has none)
- Alphabet trainer: all 36 letters, sounds and example words
- Review mode (spaced repetition) + "My mistakes" practice
- Stories: short dialogues with comprehension questions
- Checkpoints to pass a unit; "test out" to skip units you already know
- Speed match mini-game
- XP, daily goal, streak, stars per lesson, achievements, postcards collected from each place
- Dictionary (search, gender, audio) and phrasebook for travel
- Standard Albanian, with notes where Kosovo/Gheg speech differs
- Light/dark theme, sound on/off, reset, backup export/import

## Course (A0 → A2)
| # | Place | Topic | Grammar |
|---|-------|-------|---------|
| 1 | Tiranë | Sounds, greetings | Alphabet, ë ç dh gj ll nj q rr sh th x xh y zh |
| 2 | Durrës | Introducing yourself | Pronouns, *jam*, nationality, yes/no questions |
| 3 | Shkodër | Things around you | Gender, *një*, the definite ending (-i/-u/-a/-ja) |
| 4 | Berat | Numbers, age | Numbers, *kam*, plurals |
| 5 | Gjirokastër | Family | Possessives (im/ime, yt/jote…), *ky/kjo* |
| 6 | Korçë | Food and café | Present tense (-oj, -j verbs), *dua*, accusative |
| 7 | Vlorë | Describing, colours | Adjectives with linking article (i/e/të) |
| 8 | Sarandë | Travel, directions | Prepositions and their cases, *shkoj/vij* |
| 9 | Prishtinë | Daily routine, time | Negation, question words, -hem verbs |
| 10 | Prizren | Shopping, likes | Dative, short pronouns (më/të/i), *më pëlqen* |
| 11 | Theth | What happened | Simple past (aorist), *isha/kisha* |
| 12 | Ksamil | Plans | Future (*do të*), subjunctive, *mund/duhet* |

## Build plan
1. Contract: content format + validator (`docs/SPEC.md`, `tools/validate.mjs`)
2. App core: map, rule cards, lesson player, progress
3. Extras: review, grammar book, dictionary, alphabet, stories, game, profile, offline
4. Content: 12 units written in parallel, each checked by a second Albanian reviewer
5. Code review, fixes, phone-size testing
6. Later: host it (so it installs on the phone), real recorded audio, B1 units, speaking practice
