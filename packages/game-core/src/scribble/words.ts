import type { RandomSource } from '../types.js';
import type { ScribbleDifficulty, ScribbleRuleset, ScribbleWordEntry } from './types.js';

const CLASSIC_WORDS: readonly ScribbleWordEntry[] = [
  // Easy (40)
  { word: 'apple', difficulty: 'easy', category: 'food', pack: 'classic' },
  { word: 'house', difficulty: 'easy', category: 'places', pack: 'classic' },
  { word: 'guitar', difficulty: 'easy', category: 'music', pack: 'classic' },
  { word: 'pizza', difficulty: 'easy', category: 'food', pack: 'classic' },
  { word: 'rocket', difficulty: 'easy', category: 'space', pack: 'classic' },
  { word: 'rainbow', difficulty: 'easy', category: 'nature', pack: 'classic' },
  { word: 'penguin', difficulty: 'easy', category: 'animals', pack: 'classic' },
  { word: 'bicycle', difficulty: 'easy', category: 'transport', pack: 'classic' },
  { word: 'umbrella', difficulty: 'easy', category: 'objects', pack: 'classic' },
  { word: 'snowman', difficulty: 'easy', category: 'winter', pack: 'classic' },
  { word: 'butterfly', difficulty: 'easy', category: 'animals', pack: 'classic' },
  { word: 'camera', difficulty: 'easy', category: 'objects', pack: 'classic' },
  { word: 'balloon', difficulty: 'easy', category: 'party', pack: 'classic' },
  { word: 'elephant', difficulty: 'easy', category: 'animals', pack: 'classic' },
  { word: 'sunglasses', difficulty: 'easy', category: 'fashion', pack: 'classic' },
  { word: 'cupcake', difficulty: 'easy', category: 'food', pack: 'classic' },
  { word: 'island', difficulty: 'easy', category: 'nature', pack: 'classic' },
  { word: 'clock', difficulty: 'easy', category: 'objects', pack: 'classic' },
  { word: 'crown', difficulty: 'easy', category: 'objects', pack: 'classic' },
  { word: 'ice cream', difficulty: 'easy', category: 'food', pack: 'classic' },
  { word: 'banana', difficulty: 'easy', category: 'food', pack: 'classic' },
  { word: 'castle', difficulty: 'easy', category: 'places', pack: 'classic' },
  { word: 'dolphin', difficulty: 'easy', category: 'animals', pack: 'classic' },
  { word: 'ladder', difficulty: 'easy', category: 'objects', pack: 'classic' },
  { word: 'pencil', difficulty: 'easy', category: 'objects', pack: 'classic' },
  { word: 'sailboat', difficulty: 'easy', category: 'transport', pack: 'classic' },
  { word: 'turtle', difficulty: 'easy', category: 'animals', pack: 'classic' },
  { word: 'anchor', difficulty: 'easy', category: 'objects', pack: 'classic' },
  { word: 'cactus', difficulty: 'easy', category: 'nature', pack: 'classic' },
  { word: 'donut', difficulty: 'easy', category: 'food', pack: 'classic' },
  { word: 'feather', difficulty: 'easy', category: 'nature', pack: 'classic' },
  { word: 'hammer', difficulty: 'easy', category: 'tools', pack: 'classic' },
  { word: 'jellyfish', difficulty: 'easy', category: 'animals', pack: 'classic' },
  { word: 'key', difficulty: 'easy', category: 'objects', pack: 'classic' },
  { word: 'lantern', difficulty: 'easy', category: 'objects', pack: 'classic' },
  { word: 'mushroom', difficulty: 'easy', category: 'nature', pack: 'classic' },
  { word: 'octopus', difficulty: 'easy', category: 'animals', pack: 'classic' },
  { word: 'popcorn', difficulty: 'easy', category: 'food', pack: 'classic' },
  { word: 'robot', difficulty: 'easy', category: 'tech', pack: 'classic' },
  { word: 'trophy', difficulty: 'easy', category: 'sports', pack: 'classic' },

  // Medium (40)
  { word: 'lighthouse', difficulty: 'medium', category: 'places', pack: 'classic' },
  { word: 'volcano', difficulty: 'medium', category: 'nature', pack: 'classic' },
  { word: 'telescope', difficulty: 'medium', category: 'science', pack: 'classic' },
  { word: 'hammock', difficulty: 'medium', category: 'objects', pack: 'classic' },
  { word: 'boomerang', difficulty: 'medium', category: 'objects', pack: 'classic' },
  { word: 'compass', difficulty: 'medium', category: 'objects', pack: 'classic' },
  { word: 'astronaut', difficulty: 'medium', category: 'space', pack: 'classic' },
  { word: 'skateboard', difficulty: 'medium', category: 'sports', pack: 'classic' },
  { word: 'headphones', difficulty: 'medium', category: 'tech', pack: 'classic' },
  { word: 'windmill', difficulty: 'medium', category: 'places', pack: 'classic' },
  { word: 'campfire', difficulty: 'medium', category: 'nature', pack: 'classic' },
  { word: 'waterfall', difficulty: 'medium', category: 'nature', pack: 'classic' },
  { word: 'submarine', difficulty: 'medium', category: 'transport', pack: 'classic' },
  { word: 'parachute', difficulty: 'medium', category: 'sports', pack: 'classic' },
  { word: 'hourglass', difficulty: 'medium', category: 'objects', pack: 'classic' },
  { word: 'flamingo', difficulty: 'medium', category: 'animals', pack: 'classic' },
  { word: 'backpack', difficulty: 'medium', category: 'objects', pack: 'classic' },
  { word: 'chessboard', difficulty: 'medium', category: 'games', pack: 'classic' },
  { word: 'fireworks', difficulty: 'medium', category: 'party', pack: 'classic' },
  { word: 'igloo', difficulty: 'medium', category: 'places', pack: 'classic' },
  { word: 'kangaroo', difficulty: 'medium', category: 'animals', pack: 'classic' },
  { word: 'magnet', difficulty: 'medium', category: 'science', pack: 'classic' },
  { word: 'microscope', difficulty: 'medium', category: 'science', pack: 'classic' },
  { word: 'pancake', difficulty: 'medium', category: 'food', pack: 'classic' },
  { word: 'pyramid', difficulty: 'medium', category: 'places', pack: 'classic' },
  { word: 'scarecrow', difficulty: 'medium', category: 'places', pack: 'classic' },
  { word: 'snorkel', difficulty: 'medium', category: 'sports', pack: 'classic' },
  { word: 'trampoline', difficulty: 'medium', category: 'sports', pack: 'classic' },
  { word: 'unicorn', difficulty: 'medium', category: 'fantasy', pack: 'classic' },
  { word: 'violin', difficulty: 'medium', category: 'music', pack: 'classic' },
  { word: 'accordion', difficulty: 'medium', category: 'music', pack: 'classic' },
  { word: 'binoculars', difficulty: 'medium', category: 'objects', pack: 'classic' },
  { word: 'carousel', difficulty: 'medium', category: 'places', pack: 'classic' },
  { word: 'dragonfly', difficulty: 'medium', category: 'animals', pack: 'classic' },
  { word: 'escalator', difficulty: 'medium', category: 'places', pack: 'classic' },
  { word: 'fountain', difficulty: 'medium', category: 'places', pack: 'classic' },
  { word: 'hot air balloon', difficulty: 'medium', category: 'transport', pack: 'classic' },
  { word: 'pendulum', difficulty: 'medium', category: 'science', pack: 'classic' },
  { word: 'sandwich', difficulty: 'medium', category: 'food', pack: 'classic' },
  { word: 'treasure chest', difficulty: 'medium', category: 'fantasy', pack: 'classic' },

  // Hard (40)
  { word: 'constellation', difficulty: 'hard', category: 'space', pack: 'classic' },
  { word: 'labyrinth', difficulty: 'hard', category: 'places', pack: 'classic' },
  { word: 'silhouette', difficulty: 'hard', category: 'art', pack: 'classic' },
  { word: 'chameleon', difficulty: 'hard', category: 'animals', pack: 'classic' },
  { word: 'aurora', difficulty: 'hard', category: 'nature', pack: 'classic' },
  { word: 'origami', difficulty: 'hard', category: 'art', pack: 'classic' },
  { word: 'metronome', difficulty: 'hard', category: 'music', pack: 'classic' },
  { word: 'kaleidoscope', difficulty: 'hard', category: 'objects', pack: 'classic' },
  { word: 'eclipse', difficulty: 'hard', category: 'space', pack: 'classic' },
  { word: 'glacier', difficulty: 'hard', category: 'nature', pack: 'classic' },
  { word: 'catapult', difficulty: 'hard', category: 'history', pack: 'classic' },
  { word: 'periscope', difficulty: 'hard', category: 'science', pack: 'classic' },
  { word: 'sundial', difficulty: 'hard', category: 'objects', pack: 'classic' },
  { word: 'avalanche', difficulty: 'hard', category: 'nature', pack: 'classic' },
  { word: 'black hole', difficulty: 'hard', category: 'space', pack: 'classic' },
  { word: 'domino effect', difficulty: 'hard', category: 'games', pack: 'classic' },
  { word: 'ferris wheel', difficulty: 'hard', category: 'places', pack: 'classic' },
  { word: 'gravity', difficulty: 'hard', category: 'science', pack: 'classic' },
  { word: 'hibernation', difficulty: 'hard', category: 'nature', pack: 'classic' },
  { word: 'illusion', difficulty: 'hard', category: 'art', pack: 'classic' },
  { word: 'juggling', difficulty: 'hard', category: 'performance', pack: 'classic' },
  { word: 'marionette', difficulty: 'hard', category: 'performance', pack: 'classic' },
  { word: 'mirage', difficulty: 'hard', category: 'nature', pack: 'classic' },
  { word: 'mosaic', difficulty: 'hard', category: 'art', pack: 'classic' },
  { word: 'nebula', difficulty: 'hard', category: 'space', pack: 'classic' },
  { word: 'oasis', difficulty: 'hard', category: 'nature', pack: 'classic' },
  { word: 'prism', difficulty: 'hard', category: 'science', pack: 'classic' },
  { word: 'quicksand', difficulty: 'hard', category: 'nature', pack: 'classic' },
  { word: 'reflection', difficulty: 'hard', category: 'science', pack: 'classic' },
  { word: 'roller coaster', difficulty: 'hard', category: 'places', pack: 'classic' },
  { word: 'sandcastle', difficulty: 'hard', category: 'places', pack: 'classic' },
  { word: 'seahorse', difficulty: 'hard', category: 'animals', pack: 'classic' },
  { word: 'skyline', difficulty: 'hard', category: 'places', pack: 'classic' },
  { word: 'stalactite', difficulty: 'hard', category: 'nature', pack: 'classic' },
  { word: 'tightrope', difficulty: 'hard', category: 'performance', pack: 'classic' },
  { word: 'time machine', difficulty: 'hard', category: 'scifi', pack: 'classic' },
  { word: 'tornado', difficulty: 'hard', category: 'nature', pack: 'classic' },
  { word: 'typewriter', difficulty: 'hard', category: 'objects', pack: 'classic' },
  { word: 'ventriloquist', difficulty: 'hard', category: 'performance', pack: 'classic' },
  { word: 'zen garden', difficulty: 'hard', category: 'places', pack: 'classic' },
];

const INDIAN_WORDS: readonly ScribbleWordEntry[] = [
  // Easy (20)
  { word: 'samosa', difficulty: 'easy', category: 'indian_food', pack: 'indian' },
  { word: 'chai', difficulty: 'easy', category: 'indian_food', pack: 'indian' },
  { word: 'cricket', difficulty: 'easy', category: 'sports', pack: 'indian' },
  { word: 'auto rickshaw', difficulty: 'easy', category: 'transport', pack: 'indian' },
  { word: 'diya', difficulty: 'easy', category: 'festivals', pack: 'indian' },
  { word: 'mango', difficulty: 'easy', category: 'indian_food', pack: 'indian' },
  { word: 'jalebi', difficulty: 'easy', category: 'indian_food', pack: 'indian' },
  { word: 'dosa', difficulty: 'easy', category: 'indian_food', pack: 'indian' },
  { word: 'lotus', difficulty: 'easy', category: 'nature', pack: 'indian' },
  { word: 'peacock', difficulty: 'easy', category: 'animals', pack: 'indian' },
  { word: 'kite', difficulty: 'easy', category: 'festivals', pack: 'indian' },
  { word: 'bangles', difficulty: 'easy', category: 'fashion', pack: 'indian' },
  { word: 'taj mahal', difficulty: 'easy', category: 'landmarks', pack: 'indian' },
  { word: 'pani puri', difficulty: 'easy', category: 'indian_food', pack: 'indian' },
  { word: 'ladoo', difficulty: 'easy', category: 'indian_food', pack: 'indian' },
  { word: 'gulab jamun', difficulty: 'easy', category: 'indian_food', pack: 'indian' },
  { word: 'biryani', difficulty: 'easy', category: 'indian_food', pack: 'indian' },
  { word: 'rangoli', difficulty: 'easy', category: 'festivals', pack: 'indian' },
  { word: 'holi', difficulty: 'easy', category: 'festivals', pack: 'indian' },
  { word: 'tabla', difficulty: 'easy', category: 'music', pack: 'indian' },

  // Medium (20)
  { word: 'dhol', difficulty: 'medium', category: 'music', pack: 'indian' },
  { word: 'mehendi', difficulty: 'medium', category: 'festivals', pack: 'indian' },
  { word: 'tandoor', difficulty: 'medium', category: 'indian_food', pack: 'indian' },
  { word: 'houseboat', difficulty: 'medium', category: 'travel', pack: 'indian' },
  { word: 'chappal', difficulty: 'medium', category: 'fashion', pack: 'indian' },
  { word: 'matka', difficulty: 'medium', category: 'objects', pack: 'indian' },
  { word: 'charpai', difficulty: 'medium', category: 'objects', pack: 'indian' },
  { word: 'kulfi', difficulty: 'medium', category: 'indian_food', pack: 'indian' },
  { word: 'gulli danda', difficulty: 'medium', category: 'games', pack: 'indian' },
  { word: 'carrom', difficulty: 'medium', category: 'games', pack: 'indian' },
  { word: 'sitar', difficulty: 'medium', category: 'music', pack: 'indian' },
  { word: 'turban', difficulty: 'medium', category: 'fashion', pack: 'indian' },
  { word: 'jhula', difficulty: 'medium', category: 'objects', pack: 'indian' },
  { word: 'thali', difficulty: 'medium', category: 'indian_food', pack: 'indian' },
  { word: 'vada pav', difficulty: 'medium', category: 'indian_food', pack: 'indian' },
  { word: 'tiffin box', difficulty: 'medium', category: 'objects', pack: 'indian' },
  { word: 'masala dabba', difficulty: 'medium', category: 'objects', pack: 'indian' },
  { word: 'chai tapri', difficulty: 'medium', category: 'places', pack: 'indian' },
  { word: 'dandiya', difficulty: 'medium', category: 'festivals', pack: 'indian' },
  { word: 'bhangra', difficulty: 'medium', category: 'performance', pack: 'indian' },

  // Hard (20)
  { word: 'chandrayaan', difficulty: 'hard', category: 'space', pack: 'indian' },
  { word: 'gateway of india', difficulty: 'hard', category: 'landmarks', pack: 'indian' },
  { word: 'kathakali', difficulty: 'hard', category: 'performance', pack: 'indian' },
  { word: 'monsoon', difficulty: 'hard', category: 'nature', pack: 'indian' },
  { word: 'howrah bridge', difficulty: 'hard', category: 'landmarks', pack: 'indian' },
  { word: 'hawa mahal', difficulty: 'hard', category: 'landmarks', pack: 'indian' },
  { word: 'dal lake', difficulty: 'hard', category: 'landmarks', pack: 'indian' },
  { word: 'marigold garland', difficulty: 'hard', category: 'festivals', pack: 'indian' },
  { word: 'puppet show', difficulty: 'hard', category: 'performance', pack: 'indian' },
  { word: 'kite festival', difficulty: 'hard', category: 'festivals', pack: 'indian' },
  { word: 'bollywood', difficulty: 'hard', category: 'culture', pack: 'indian' },
  { word: 'banyan tree', difficulty: 'hard', category: 'nature', pack: 'indian' },
  { word: 'qutub minar', difficulty: 'hard', category: 'landmarks', pack: 'indian' },
  { word: 'india gate', difficulty: 'hard', category: 'landmarks', pack: 'indian' },
  { word: 'local train', difficulty: 'hard', category: 'transport', pack: 'indian' },
  { word: 'street food', difficulty: 'hard', category: 'indian_food', pack: 'indian' },
  { word: 'coconut water', difficulty: 'hard', category: 'indian_food', pack: 'indian' },
  { word: 'clay pot', difficulty: 'hard', category: 'objects', pack: 'indian' },
  { word: 'brass lamp', difficulty: 'hard', category: 'objects', pack: 'indian' },
  { word: 'elephant parade', difficulty: 'hard', category: 'festivals', pack: 'indian' },
];

export const SCRIBBLE_WORD_BANK: readonly ScribbleWordEntry[] = [...CLASSIC_WORDS, ...INDIAN_WORDS];

export function getScribbleWordPool(ruleset: ScribbleRuleset): readonly ScribbleWordEntry[] {
  return ruleset === 'indian_mix' ? SCRIBBLE_WORD_BANK : CLASSIC_WORDS;
}

function pickRandomFrom<T>(items: readonly T[], rng: RandomSource): T {
  const index = Math.min(items.length - 1, Math.max(0, Math.floor(rng() * items.length)));
  return items[index]!;
}

/** Pick 3 distinct candidate words (1 easy, 1 medium, 1 hard) avoiding recently used words. */
export function pickScribbleWordChoices(
  ruleset: ScribbleRuleset,
  usedWords: readonly string[],
  rng: RandomSource,
): readonly string[] {
  const pool = getScribbleWordPool(ruleset);
  const usedSet = new Set(usedWords.map((word) => word.toLowerCase()));
  const difficulties: readonly ScribbleDifficulty[] = ['easy', 'medium', 'hard'];
  const chosen: string[] = [];

  for (const difficulty of difficulties) {
    const byDifficulty = pool.filter((entry) => entry.difficulty === difficulty);
    const unused = byDifficulty.filter(
      (entry) => !usedSet.has(entry.word.toLowerCase()) && !chosen.includes(entry.word),
    );
    const candidates =
      unused.length > 0 ? unused : byDifficulty.filter((entry) => !chosen.includes(entry.word));
    if (candidates.length > 0) {
      chosen.push(pickRandomFrom(candidates, rng).word);
    }
  }

  return chosen;
}
