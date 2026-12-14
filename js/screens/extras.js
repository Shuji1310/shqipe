// Registers every screen beyond the core (home, unit, lesson, checkpoint) with the router.
import { registerScreen } from '../main.js';
import review from './review.js';
import grammar from './grammar.js';
import words from './words.js';
import alphabet from './alphabet.js';
import phrasebook from './phrasebook.js';
import story from './story.js';
import game from './game.js';
import profile from './profile.js';

registerScreen('review', review);
registerScreen('grammar', grammar);
registerScreen('words', words);
registerScreen('alphabet', alphabet);
registerScreen('phrasebook', phrasebook);
registerScreen('story', story);
registerScreen('game', game);
registerScreen('profile', profile);
