import type { RandomSource } from '../types.js';
import {
  UNO_COLORS,
  UnoRuleError,
  type UnoActionValue,
  type UnoCard,
  type UnoNumberValue,
} from './types.js';

const NON_ZERO_NUMBERS: readonly UnoNumberValue[] = ['1', '2', '3', '4', '5', '6', '7', '8', '9'];
const ACTION_VALUES: readonly UnoActionValue[] = ['skip', 'reverse', 'draw_two'];

export const UNO_DECK_SIZE = 108;
export const UNO_INITIAL_HAND_SIZE = 7;

export function isNumberCard(card: UnoCard): boolean {
  return card.color !== 'wild' && card.value.length === 1 && card.value >= '0' && card.value <= '9';
}

export function getCardPointValue(card: UnoCard): number {
  if (card.color === 'wild') {
    return 50;
  }
  if (card.value === 'skip' || card.value === 'reverse' || card.value === 'draw_two') {
    return 20;
  }
  return Number(card.value);
}

/** Creates a standard 108-card UNO deck with deterministic unique card IDs. */
export function createStandardUnoDeck(): UnoCard[] {
  const deck: UnoCard[] = [];

  for (const color of UNO_COLORS) {
    deck.push({ id: `${color}-0-0`, color, value: '0' });

    for (const value of NON_ZERO_NUMBERS) {
      deck.push({ id: `${color}-${value}-0`, color, value });
      deck.push({ id: `${color}-${value}-1`, color, value });
    }

    for (const value of ACTION_VALUES) {
      deck.push({ id: `${color}-${value}-0`, color, value });
      deck.push({ id: `${color}-${value}-1`, color, value });
    }
  }

  for (let i = 0; i < 4; i += 1) {
    deck.push({ id: `wild-${i}`, color: 'wild', value: 'wild' });
    deck.push({ id: `wild_draw_four-${i}`, color: 'wild', value: 'wild_draw_four' });
  }

  return deck;
}

function nextRandomUnit(rng: RandomSource): number {
  const value = rng();
  if (typeof value !== 'number' || Number.isNaN(value) || value < 0 || value >= 1) {
    throw new UnoRuleError('INVALID_RANDOM_SOURCE', 'Random source must return a number in [0, 1).');
  }
  return value;
}

/** Pure Fisher-Yates shuffle returning a new array. */
export function shuffleCards(cards: readonly UnoCard[], rng: RandomSource): UnoCard[] {
  const copy = [...cards];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(nextRandomUnit(rng) * (i + 1));
    const current = copy[i];
    const target = copy[j];
    if (current && target) {
      copy[i] = target;
      copy[j] = current;
    }
  }
  return copy;
}
