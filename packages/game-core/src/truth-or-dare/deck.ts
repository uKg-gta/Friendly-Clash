import type { RandomSource } from '../types.js';
import type {
  TruthOrDareIntensity,
  TruthOrDareIntensityFilter,
  TruthOrDarePrompt,
  TruthOrDarePromptType,
} from './types.js';
import { TRUTH_OR_DARE_INTENSITIES, TRUTH_OR_DARE_INTENSITY_FILTERS, TRUTH_OR_DARE_PROMPT_TYPES } from './types.js';

function makePrompts(
  intensity: TruthOrDareIntensity,
  type: TruthOrDarePromptType,
  items: readonly string[],
): readonly TruthOrDarePrompt[] {
  return items.map((prompt, index) => ({
    id: `tod_${intensity}_${type}_${String(index + 1).padStart(2, '0')}`,
    type,
    intensity,
    prompt,
    isCustom: false,
  }));
}

export const TRUTH_OR_DARE_PROMPT_BANK: readonly TruthOrDarePrompt[] = [
  // Light — Truth (16)
  ...makePrompts('light', 'truth', [
    'What is the silliest song you secretly enjoy singing along to when nobody is around?',
    'What is the most harmless white lie you have ever told to get out of a chore?',
    'Which cartoon or movie character do you relate to the most right now?',
    'What is the weirdest food combination you genuinely like?',
    'What is a tiny everyday habit you wish you could quit instantly?',
    'Which snack in your kitchen disappears the fastest whenever you buy it?',
    'What is the last photo you took on your phone that made you smile?',
    'If you had to rename yourself for a week, what name would you pick?',
    'What is one trend everyone loved that you never really understood?',
    'What is your most used emoji this month, and what does it say about you?',
    'Who in this group would survive the longest in a zombie comedy movie?',
    'What is the funniest misheard lyric you sang confidently for years?',
    'What small compliment has stayed in your memory for way longer than expected?',
    'If your weekend plans were a weather forecast, what would they be?',
    'What is a childhood game you still secretly want to play again?',
    'Which fictional world would you visit strictly for its street food?',
  ]),

  // Light — Dare (16)
  ...makePrompts('light', 'dare', [
    'Speak like a dramatic sports commentator for the next 30 seconds.',
    'Give the player after you in turn order a sincere 10-second hype intro.',
    'Show your best puzzled detective face and hold it for 5 seconds on voice or describe it dramatically.',
    'Say a tongue twister twice as fast as you can without stopping.',
    'Send one word in chat that sums up your energy right now—no explanation allowed.',
    'Describe your favorite meal like a fancy cooking-show judge.',
    'Do your best impression of a cheerful morning radio host welcoming the room.',
    'Name three things in the room near you that start with the same letter.',
    'Hum the opening tune of a famous movie and let the group guess it.',
    'Speak in rhymes until your next turn begins.',
    'Type your next answer using only emojis plus three words max.',
    'Invent a brand-new catchy slogan for the person sitting before you in turn order.',
    'Pitch an absurd new Olympic sport in under 20 seconds.',
    'Give your most theatrical slow-clap while announcing your own victory.',
    'Tell a one-sentence mystery story that ends with the word "banana".',
    'Pretend you just won an award for napping and give a 15-second acceptance speech.',
  ]),

  // Medium — Truth (16)
  ...makePrompts('medium', 'truth', [
    'What is an opinion you hold about a popular movie or show that always sparks debate?',
    'When was the last time you laughed so hard you could not finish your sentence?',
    'What is the boldest spontaneous plan you have ever actually followed through on?',
    'Who in this room do you think gives the best advice under pressure?',
    'What is a skill you pretend to be decent at even though you mostly wing it?',
    'What was the most memorable awkward moment you had in school or college?',
    'What is one thing you used to be nervous about that feels easy now?',
    'If you could swap daily routines with someone in this circle for a day, who and why?',
    'What is the longest message you deleted right before pressing send?',
    'Which friend here is most likely to accidentally start a wild rumor by misunderstanding a text?',
    'What hobby did you drop way too quickly after buying all the gear for it?',
    'What is a piece of feedback that annoyed you at first but turned out completely right?',
    'Which app on your phone steals way more of your focus than you want to admit?',
    'When did you realize you had become "the planner" or "the chaos agent" in a group?',
    'What is a goal you quietly keep to yourself until you are sure it is happening?',
    'If everyone here wrote a review of you as a travel buddy, what would the headline say?',
  ]),

  // Medium — Dare (16)
  ...makePrompts('medium', 'dare', [
    'Share the most honest one-sentence roast of your own texting habits.',
    'Act out how you react when you hear unexpected good news in 10 seconds.',
    'Pick a friend in this room and defend their most questionable food take seriously.',
    'Give a 20-second TED Talk on why your favorite comfort show deserves a prize.',
    'Switch to formal royal English for your entire next round.',
    'Rank three snacks from legendary to overrated with zero hesitation.',
    'Do a dramatic movie-trailer voiceover introducing the current game room.',
    'Confess the last song you replayed three times in a row and sing one line of it.',
    'Make up a completely believable fake trivia fact and see who buys it.',
    'Compliment every player currently in the room using only one unique word each.',
    'Explain a normal household chore as if it were a high-stakes heist mission.',
    'Narrate your exact day so far in five dramatic headlines.',
    'Challenge the host to a 3-word story battle starting right now.',
    'Speak exclusively in questions until the group confirms your turn.',
    'Describe your dream vacation using only movie titles or song names.',
    'Give a playful victory toast predicting who wins the next competitive match tonight.',
  ]),

  // Spicy — Truth (16, playful and bold — never coercive, dangerous, humiliating, or explicit)
  ...makePrompts('spicy', 'truth', [
    'What is your boldest hot take about modern dating or friendship etiquette?',
    'Have you ever left a message on read on purpose because you needed a dramatic pause?',
    'Who in this group would you trust least to guard a surprise party secret?',
    'What is the cheekiest comeback you thought of only five minutes too late?',
    'If we judged your personality by your late-night search history, what vibe would it give off?',
    'What is the most dramatic overreaction you still laugh about today?',
    'Which player here is most likely to charm their way out of trouble with one smile?',
    'What is a green flag you notice instantly that most people overlook?',
    'What is a playful dealbreaker that would make you politely decline a second hangout?',
    'What is the bravest text you ever typed, hit send on, and immediately tossed your phone away?',
    'Who in this circle would cause the funniest chaos as a wedding MC?',
    'What is one rule of "being an adult" that you gleefully ignore whenever you can?',
    'If you had to tell the room one plot twist nobody expects about you, what would it be?',
    'What is the most competitive you have ever gotten over a supposedly casual game?',
    'Have you ever talked yourself into believing a bad idea was "character development"? What happened?',
    'If you were casting a sitcom based on this friend group, which chaotic role belongs to you?',
  ]),

  // Spicy — Dare (16, playful and bold — never coercive, dangerous, humiliating, or explicit)
  ...makePrompts('spicy', 'dare', [
    'Deliver your smoothest cheesy pick-up line aimed at a cup of coffee or your phone.',
    'Give a playful, affectionate one-line roast of the person who spoke before you.',
    'Do your boldest runway-announcer commentary introducing tonight’s most dramatic player.',
    'Record or speak a 15-second dramatic reality-TV confessional about this room.',
    'Pick two players and announce which movie duo energy they accidentally give off.',
    'Drop a fearless hot take that you know at least half the room will disagree with.',
    'Read out your most dramatic imaginary apology note to your snooze button.',
    'Act like a strict celebrity judge rating everyone’s game-night dedication out of 10.',
    'Hype yourself up like an undefeated wrestling champion for 15 full seconds.',
    'Tell the group one bold prediction for what happens before this night ends.',
    'Give the host a dramatic nickname that everyone may playfully use for the rest of the session.',
    'Confess your most shameless comfort-binge habit in the voice of a guilty detective.',
    'Pick a friend here and pitch why they deserve their own dramatic spin-off series.',
    'Write a two-line poetic ode to your favorite midnight snack right in the Answers Tray.',
    'Pretend you just got caught sneaking the last slice of pizza and plead your case passionately.',
    'Give a fierce dramatic gasp and drop a completely harmless cliffhanger like a soap opera finale.',
  ]),
];

export function isTruthOrDareIntensity(value: unknown): value is TruthOrDareIntensity {
  return typeof value === 'string' && (TRUTH_OR_DARE_INTENSITIES as readonly string[]).includes(value);
}

export function isTruthOrDareIntensityFilter(value: unknown): value is TruthOrDareIntensityFilter {
  return typeof value === 'string' && (TRUTH_OR_DARE_INTENSITY_FILTERS as readonly string[]).includes(value);
}

export function isTruthOrDarePromptType(value: unknown): value is TruthOrDarePromptType {
  return typeof value === 'string' && (TRUTH_OR_DARE_PROMPT_TYPES as readonly string[]).includes(value);
}

export function getTruthOrDarePrompts(
  intensity: TruthOrDareIntensityFilter,
  type: TruthOrDarePromptType,
  customPrompts: readonly TruthOrDarePrompt[] = [],
): readonly TruthOrDarePrompt[] {
  const matchesFilter = (entry: TruthOrDarePrompt): boolean =>
    entry.type === type && (intensity === 'all' || entry.intensity === intensity);
  return [...TRUTH_OR_DARE_PROMPT_BANK.filter(matchesFilter), ...customPrompts.filter(matchesFilter)];
}

export function shuffleTruthOrDarePrompts(
  prompts: readonly TruthOrDarePrompt[],
  rng: RandomSource,
): TruthOrDarePrompt[] {
  const copy = [...prompts];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const sample = rng();
    const clamped = Number.isFinite(sample) ? Math.max(0, Math.min(0.999999999, sample)) : 0;
    const j = Math.floor(clamped * (i + 1));
    const current = copy[i]!;
    copy[i] = copy[j]!;
    copy[j] = current;
  }
  return copy;
}

export function buildShuffledTruthOrDareDeck(
  intensity: TruthOrDareIntensityFilter,
  type: TruthOrDarePromptType,
  rng: RandomSource,
  customPrompts: readonly TruthOrDarePrompt[] = [],
  avoidFirstId: string | null = null,
): TruthOrDarePrompt[] {
  const pool = getTruthOrDarePrompts(intensity, type, customPrompts);
  const shuffled = shuffleTruthOrDarePrompts(pool, rng);
  if (avoidFirstId && shuffled.length > 1 && shuffled[0]?.id === avoidFirstId) {
    const swapIdx = shuffled.length - 1;
    const first = shuffled[0]!;
    shuffled[0] = shuffled[swapIdx]!;
    shuffled[swapIdx] = first;
  }
  return shuffled;
}
