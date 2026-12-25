import type { RandomSource } from '../types.js';
import type {
  TruthOrDareIntensity,
  TruthOrDareIntensityFilter,
  TruthOrDarePrompt,
  TruthOrDarePromptType,
} from './types.js';
import { TRUTH_OR_DARE_INTENSITIES, TRUTH_OR_DARE_INTENSITY_FILTERS, TRUTH_OR_DARE_PROMPT_TYPES } from './types.js';

export interface TruthOrDareIntensityMeta {
  readonly id: TruthOrDareIntensityFilter;
  readonly label: string;
  readonly subtitle: string;
  readonly accentColor: string;
}

export const TRUTH_OR_DARE_INTENSITY_META: readonly TruthOrDareIntensityMeta[] = [
  {
    id: 'all',
    label: 'All Tiers',
    subtitle: 'Mix of Light, Medium & Spicy',
    accentColor: '#D6B36A',
  },
  {
    id: 'light',
    label: 'Light',
    subtitle: 'Easy laughs & warm icebreakers',
    accentColor: '#5CD6A8',
  },
  {
    id: 'medium',
    label: 'Medium',
    subtitle: 'Playful stories & fun dares',
    accentColor: '#E8A849',
  },
  {
    id: 'spicy',
    label: 'Spicy',
    subtitle: 'Bold confessions & cheeky challenges',
    accentColor: '#E56B7C',
  },
] as const;

export function isTruthOrDarePromptType(value: unknown): value is TruthOrDarePromptType {
  return typeof value === 'string' && (TRUTH_OR_DARE_PROMPT_TYPES as readonly string[]).includes(value);
}

export function isTruthOrDareIntensity(value: unknown): value is TruthOrDareIntensity {
  return typeof value === 'string' && (TRUTH_OR_DARE_INTENSITIES as readonly string[]).includes(value);
}

export function isTruthOrDareIntensityFilter(value: unknown): value is TruthOrDareIntensityFilter {
  return typeof value === 'string' && (TRUTH_OR_DARE_INTENSITY_FILTERS as readonly string[]).includes(value);
}

function makePrompts(
  type: TruthOrDarePromptType,
  intensity: TruthOrDareIntensity,
  prefix: string,
  prompts: readonly string[],
): readonly TruthOrDarePrompt[] {
  return prompts.map((prompt, index) => ({
    id: `tod_${prefix}_${String(index + 1).padStart(2, '0')}`,
    type,
    intensity,
    prompt,
  }));
}

const LIGHT_TRUTHS = makePrompts('truth', 'light', 'lt', [
  'What is the most irrational fear you still secretly have?',
  'Which song do you shamelessly belt out when nobody is around?',
  'What is the weirdest food combination you genuinely enjoy?',
  'What was the last small thing that made you laugh way harder than expected?',
  'If you had to eat one comfort meal for an entire week, what would it be?',
  'What is a movie everyone loves that you secretly found overrated?',
  'What is the most useless talent you are strangely proud of?',
  'Which childhood cartoon or show could you still happily watch today?',
  'What is the pettiest reason you ever avoided a phone call?',
  'If your friends made a documentary about you, what would the title be?',
  'What is the funniest autocorrect fail you have ever sent?',
  'Which app on your phone do you open out of pure reflex when bored?',
  'What is a harmless habit you have that nobody in this room knows about?',
  'If you could instantly master any hobby overnight, which one would you pick?',
  'What is the worst haircut or fashion phase you went through growing up?',
  'What is one everyday task you procrastinate on more than anything else?',
]);

const LIGHT_DARES = makePrompts('dare', 'light', 'ld', [
  'Speak in your most dramatic movie-trailer voice for the next two turns.',
  'Give a 15-second acceptance speech thanking everyone in this room for a completely made-up award.',
  'Hum the chorus of a famous song until someone in the room guesses it.',
  'Describe your day so far using only five words.',
  'Invent a catchy 10-second jingle for the nearest object next to you.',
  'Do your best impression of a sports commentator narrating someone making tea.',
  'Spell your own first name backward out loud without pausing.',
  'Give a sincere, overly poetic compliment to the player sitting next in turn order.',
  'Tell a two-sentence bedtime story starring your favorite snack.',
  'Hold a completely serious poker face while everyone else tries to make you smile for 15 seconds.',
  'Talk in rhymes for your next three sentences.',
  'Act like a five-star restaurant waiter describing plain water as a luxury dish.',
  'Name five things in the room around you in under seven seconds.',
  'Introduce yourself to the group as if you were a royal diplomat from a fictional kingdom.',
  'Share the last harmless photo description from your camera roll in the style of an art critic.',
  'Do a dramatic slow-motion victory celebration right now.',
]);

const MEDIUM_TRUTHS = makePrompts('truth', 'medium', 'mt', [
  'What is the funniest white lie you told to get out of plans?',
  'Who in this room would you trust least to navigate a road trip without GPS?',
  'What is an embarrassing moment from school or college that still pops into your head at 2 AM?',
  'Have you ever pretended to understand a reference just to fit into a conversation? What was it?',
  'What is the most impulsive purchase you made and immediately regretted?',
  'Which person in this room is most likely to accidentally go viral online, and why?',
  'What is a piece of advice you give other people that you rarely follow yourself?',
  'When was the last time you were completely wrong in an argument and knew it halfway through?',
  'What is the most dramatic overreaction you have had to a tiny inconvenience?',
  'If you could erase one awkward text you ever sent from history, which kind of text would it be?',
  'Who in this group would survive the shortest time on a deserted island?',
  'What is a goal you quietly gave up on faster than you expected?',
  'What is the weirdest daydream you have ever caught yourself having in public?',
  'Have you ever blamed someone else for a harmless mistake you made? Spill the story.',
  'What is one thing you judge people a tiny bit for, even though you know you should not?',
  'Which habit of yours do you think your closest friends tease you about the most?',
]);

const MEDIUM_DARES = makePrompts('dare', 'medium', 'md', [
  'Let the group pick a random everyday word and deliver a 20-second TED Talk about it.',
  'Send a totally wholesome, over-the-top hype message in Room Chat to the last person who spoke.',
  'Do your best impression of a famous celebrity or movie character until someone guesses who it is.',
  'Read the last message you typed in Room Chat (or invent one) as if it were a Shakespearean tragedy.',
  'Pitch a terrible startup idea to the group for 20 seconds and defend it with total confidence.',
  'Attempt to say a tongue twister three times fast on voice or in one clean voice note.',
  'Rename yourself in character and answer every question as a detective until your next turn.',
  'Freestyle a four-line rap about tonight’s game session.',
  'Rate three everyday chores as if you were an Olympic judge giving out scores and commentary.',
  'Tell a completely made-up fun fact with such confidence that the group has to vote if it is real.',
  'Sing the Happy Birthday song in the style of an opera singer.',
  'Narrate your next 15 seconds in the third person like a nature documentary host.',
  'Give an enthusiastic weather forecast predicting the mood of everyone in this room.',
  'Act out a dramatic plot twist reveal using only your voice and pacing.',
  'Come up with a brand-new nickname for each player in the room in under 20 seconds.',
  'Perform a 15-second infomercial trying to sell a single sock.',
]);

const SPICY_TRUTHS = makePrompts('truth', 'spicy', 'st', [
  'What is the boldest crush confession you ever kept to yourself?',
  'Who in this room do you think has the best poker face when hiding a secret?',
  'What is the most chaotic first impression you ever made on someone you wanted to impress?',
  'What is a red flag you used to ignore that you now spot in five seconds flat?',
  'If you had to swap lives with one person in this room for 48 hours, who would you pick and why?',
  'What is the cheekiest excuse you have ever used to leave a boring party early?',
  'What is an unpopular opinion you hold that would instantly start a debate in this group?',
  'Have you ever rehearsed a dramatic comeback in the shower days after an argument? What was the line?',
  'Who in this room would you nominate to set you up on a blind date, and who would you never trust with it?',
  'What is the biggest plot twist someone would discover if they scrolled back two years in your favorites?',
  'What is one bold thing on your bucket list that would genuinely surprise this group?',
  'Have you ever double-texted someone and then immediately turned your phone face-down in panic?',
  'What is the most competitive thing you have ever done over a completely casual game?',
  'If everyone in this room were cast in a reality TV show, who would be voted out first and who would win?',
  'What is the funniest misread signal you have ever experienced while flirting or making a new friend?',
  'What is one secret compliment you have thought about someone in this room but never said aloud?',
]);

const SPICY_DARES = makePrompts('dare', 'spicy', 'sd', [
  'Give a bold, dramatic roast—strictly affectionate and PG—of the room host in two sentences.',
  'Deliver your cheesiest pickup line with 100% serious movie-star energy.',
  'Confess your hottest harmless take about food, movies, or music and defend it for 20 seconds.',
  'Rank the top three most dramatic players in this room right now and justify your podium.',
  'Re-enact a soap-opera betrayal monologue directed at an imaginary rival for 15 seconds.',
  'Share the boldest compliment you can give to two different players in the room without smiling.',
  'Let the group choose an emotion and perform a 15-second dramatic voicemail in that exact mood.',
  'Reveal the most recent harmless thing you searched online—or take a dramatic vow of mystery and invent a wilder one.',
  'Do an ultra-confident runway walk commentary for yourself as if entering a red-carpet gala.',
  'Tell the group one bold prediction about how tonight’s session will end, in the voice of a fortune teller.',
  'Answer the next player’s follow-up question using only movie quotes or song lyrics.',
  'Give a passionate 20-second courtroom defense explaining why you are the most trustworthy player here.',
  'Switch to an overly formal Victorian-era accent and address everyone as "Your Grace" until your next turn.',
  'Compose a dramatic two-line love poem dedicated to your favorite midnight snack.',
  'Call out one friendly rivalry in this room and issue a playful challenge for the next game.',
  'Deliver a dramatic cliffhanger narration about the player who goes right after you.',
]);

export const TRUTH_OR_DARE_PROMPT_BANK: readonly TruthOrDarePrompt[] = [
  ...LIGHT_TRUTHS,
  ...LIGHT_DARES,
  ...MEDIUM_TRUTHS,
  ...MEDIUM_DARES,
  ...SPICY_TRUTHS,
  ...SPICY_DARES,
];

export function getTruthOrDarePrompts(
  type: TruthOrDarePromptType,
  intensity: TruthOrDareIntensityFilter,
  customPrompts: readonly TruthOrDarePrompt[] = [],
): readonly TruthOrDarePrompt[] {
  const matches = (item: TruthOrDarePrompt) =>
    item.type === type && (intensity === 'all' || item.intensity === intensity);
  const matchingCustom = customPrompts.filter(matches);
  const matchingBundled = TRUTH_OR_DARE_PROMPT_BANK.filter(matches);
  return [...matchingCustom, ...matchingBundled];
}

export function shuffleTruthOrDarePrompts(
  prompts: readonly TruthOrDarePrompt[],
  rng: RandomSource,
): readonly TruthOrDarePrompt[] {
  const copy = [...prompts];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const raw = rng();
    const clamped = Number.isFinite(raw) ? Math.min(Math.max(raw, 0), 0.999999999999) : 0.5;
    const j = Math.floor(clamped * (i + 1));
    const tmp = copy[i]!;
    copy[i] = copy[j]!;
    copy[j] = tmp;
  }
  return copy;
}

export function buildShuffledTruthOrDareDeck(
  type: TruthOrDarePromptType,
  intensity: TruthOrDareIntensityFilter,
  rng: RandomSource,
  customPrompts: readonly TruthOrDarePrompt[] = [],
): readonly TruthOrDarePrompt[] {
  const matchingCustom = customPrompts.filter(
    (item) => item.type === type && (intensity === 'all' || item.intensity === intensity),
  );
  const matchingBundled = TRUTH_OR_DARE_PROMPT_BANK.filter(
    (item) => item.type === type && (intensity === 'all' || item.intensity === intensity),
  );
  // Keep custom prompts prioritized at the front (shuffled among themselves) followed by shuffled bundled prompts.
  return [...shuffleTruthOrDarePrompts(matchingCustom, rng), ...shuffleTruthOrDarePrompts(matchingBundled, rng)];
}
