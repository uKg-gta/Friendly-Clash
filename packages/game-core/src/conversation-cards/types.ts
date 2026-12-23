import type { RandomSource } from '../types.js';

export type ConversationCardsRuleset = 'group_discussion' | 'round_robin';

export const CONVERSATION_CARDS_RULESETS: readonly ConversationCardsRuleset[] = [
  'group_discussion',
  'round_robin',
] as const;

export type ConversationPackId =
  | 'deep_talks'
  | 'getting_to_know'
  | 'friendship'
  | 'relationships'
  | 'would_you_rather'
  | 'midnight_talks';

export const CONVERSATION_PACK_IDS: readonly ConversationPackId[] = [
  'deep_talks',
  'getting_to_know',
  'friendship',
  'relationships',
  'would_you_rather',
  'midnight_talks',
] as const;

export type ConversationIntensity = 'light' | 'medium' | 'deep';

export const CONVERSATION_INTENSITIES: readonly ConversationIntensity[] = ['light', 'medium', 'deep'] as const;

export type ConversationIntensityFilter = 'all' | ConversationIntensity;

export const CONVERSATION_INTENSITY_FILTERS: readonly ConversationIntensityFilter[] = [
  'all',
  'light',
  'medium',
  'deep',
] as const;

export interface ConversationPackMeta {
  readonly id: ConversationPackId;
  readonly title: string;
  readonly subtitle: string;
  readonly glyph: string;
  readonly accentColor: string;
}

export interface ConversationCard {
  readonly id: string;
  readonly packId: ConversationPackId;
  readonly intensity: ConversationIntensity;
  readonly prompt: string;
}

export interface ConversationCardsPlayer {
  readonly id: string;
}

export interface ConversationCardsOptions {
  readonly players: readonly ConversationCardsPlayer[];
  readonly ruleset?: ConversationCardsRuleset;
  readonly packId?: ConversationPackId;
  readonly intensity?: ConversationIntensityFilter;
  readonly hostId?: string;
  readonly rng?: RandomSource;
}

export type ConversationCardsPhase = 'discussing' | 'finished';

export interface ConversationCardsState {
  readonly ruleset: ConversationCardsRuleset;
  readonly packId: ConversationPackId;
  readonly intensity: ConversationIntensityFilter;
  readonly hostId: string;
  readonly players: readonly ConversationCardsPlayer[];
  readonly deck: readonly ConversationCard[];
  readonly currentIndex: number;
  readonly seenCardIds: readonly string[];
  readonly skippedCardIds: readonly string[];
  readonly cardsDiscussed: number;
  readonly cardsSkipped: number;
  readonly currentSpeakerIndex: number;
  readonly turnNumber: number;
  readonly phase: ConversationCardsPhase;
  readonly endedBy: string | null;
}

export type ConversationCardsAction =
  | { readonly type: 'next_card'; readonly playerId: string; readonly expectedCardId?: string }
  | { readonly type: 'skip_card'; readonly playerId: string; readonly expectedCardId?: string }
  | {
      readonly type: 'change_pack';
      readonly playerId: string;
      readonly packId: ConversationPackId;
      readonly intensity?: ConversationIntensityFilter;
    }
  | { readonly type: 'end_session'; readonly playerId: string };

export type ConversationCardsEvent =
  | {
      readonly type: 'card_advanced';
      readonly playerId: string;
      readonly previousCardId: string | null;
      readonly nextCardId: string | null;
      readonly speakerId: string | null;
    }
  | {
      readonly type: 'card_skipped';
      readonly playerId: string;
      readonly skippedCardId: string;
      readonly nextCardId: string | null;
      readonly speakerId: string | null;
    }
  | {
      readonly type: 'pack_changed';
      readonly playerId: string;
      readonly packId: ConversationPackId;
      readonly intensity: ConversationIntensityFilter;
      readonly nextCardId: string | null;
    }
  | {
      readonly type: 'session_ended';
      readonly playerId: string;
      readonly reason: 'host_ended' | 'deck_exhausted';
      readonly cardsDiscussed: number;
      readonly cardsSkipped: number;
    };

export interface ConversationCardsPublicPlayerView {
  readonly id: string;
  readonly seat: number;
  readonly isHost: boolean;
  readonly isCurrentSpeaker: boolean;
}

export interface ConversationCardsPublicView {
  readonly gameId: 'conversation_cards';
  readonly ruleset: ConversationCardsRuleset;
  readonly packId: ConversationPackId;
  readonly intensity: ConversationIntensityFilter;
  readonly hostId: string;
  readonly viewerId: string | null;
  readonly viewerSeat: number | null;
  readonly players: readonly ConversationCardsPublicPlayerView[];
  readonly currentCard: ConversationCard | null;
  readonly cardPosition: number;
  readonly totalCards: number;
  readonly remainingCards: number;
  readonly recentCards: readonly ConversationCard[];
  readonly cardsDiscussed: number;
  readonly cardsSkipped: number;
  readonly currentSpeakerIndex: number;
  readonly turnNumber: number;
  readonly phase: ConversationCardsPhase;
  readonly endedBy: string | null;
}

export interface ConversationCardsResult {
  readonly endedBy: string | null;
  readonly ruleset: ConversationCardsRuleset;
  readonly packId: ConversationPackId;
  readonly cardsDiscussed: number;
  readonly cardsSkipped: number;
}

export type ConversationCardsErrorCode =
  | 'INVALID_PLAYER_COUNT'
  | 'DUPLICATE_PLAYER'
  | 'INVALID_PACK'
  | 'INVALID_INTENSITY'
  | 'SESSION_FINISHED'
  | 'NOT_ALLOWED'
  | 'STALE_CARD'
  | 'UNKNOWN_PLAYER';
