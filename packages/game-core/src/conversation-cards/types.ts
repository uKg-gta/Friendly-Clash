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

export interface ConversationCardPublicAnswer {
  readonly playerId: string;
  readonly text: string | null;
  readonly hidden: boolean;
}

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
  readonly blindReveal: boolean;
  readonly currentAnswers: Readonly<Record<string, string>>;
  readonly answersRevealed: boolean;
  readonly readyToAdvanceIds: readonly string[];
  readonly skipVoteIds: readonly string[];
  readonly speakerDone: boolean;
  readonly passTokensByPlayer: Readonly<Record<string, number>>;
}

export type ConversationCardsAction =
  | {
      readonly type: 'next_card';
      readonly playerId: string;
      readonly expectedCardId?: string;
      readonly force?: boolean;
    }
  | { readonly type: 'skip_card'; readonly playerId: string; readonly expectedCardId?: string }
  | {
      readonly type: 'submit_answer';
      readonly playerId: string;
      readonly text: string;
      readonly expectedCardId?: string;
    }
  | { readonly type: 'mark_spoken'; readonly playerId: string; readonly expectedCardId?: string }
  | { readonly type: 'set_blind_reveal'; readonly playerId: string; readonly enabled: boolean }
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
      readonly type: 'answer_submitted';
      readonly playerId: string;
      readonly cardId: string;
      readonly revealed: boolean;
    }
  | {
      readonly type: 'answers_revealed';
      readonly cardId: string;
    }
  | {
      readonly type: 'next_ready_updated';
      readonly playerId: string;
      readonly cardId: string;
      readonly readyCount: number;
      readonly requiredCount: number;
    }
  | {
      readonly type: 'skip_vote_updated';
      readonly playerId: string;
      readonly cardId: string;
      readonly voteCount: number;
      readonly requiredCount: number;
    }
  | {
      readonly type: 'speaker_marked_done';
      readonly playerId: string;
      readonly cardId: string;
    }
  | {
      readonly type: 'blind_reveal_changed';
      readonly playerId: string;
      readonly enabled: boolean;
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
  readonly hasAnswered: boolean;
  readonly readyToAdvance: boolean;
  readonly votedSkip: boolean;
  readonly passTokensRemaining: number;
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
  readonly blindReveal: boolean;
  readonly answersRevealed: boolean;
  readonly currentAnswers: readonly ConversationCardPublicAnswer[];
  readonly readyToAdvanceIds: readonly string[];
  readonly skipVoteIds: readonly string[];
  readonly skipVotesRequired: number;
  readonly speakerDone: boolean;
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
  | 'INVALID_ANSWER'
  | 'NO_PASS_TOKENS'
  | 'SPEAKER_NOT_DONE'
  | 'SESSION_FINISHED'
  | 'NOT_ALLOWED'
  | 'STALE_CARD'
  | 'UNKNOWN_PLAYER';
