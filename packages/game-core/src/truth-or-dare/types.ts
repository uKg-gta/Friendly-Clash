import type { RandomSource } from '../types.js';

export type TruthOrDareRuleset = 'round_robin';

export const TRUTH_OR_DARE_RULESETS: readonly TruthOrDareRuleset[] = ['round_robin'] as const;

export type TruthOrDarePromptType = 'truth' | 'dare';

export const TRUTH_OR_DARE_PROMPT_TYPES: readonly TruthOrDarePromptType[] = ['truth', 'dare'] as const;

export type TruthOrDareIntensity = 'light' | 'medium' | 'spicy';

export const TRUTH_OR_DARE_INTENSITIES: readonly TruthOrDareIntensity[] = ['light', 'medium', 'spicy'] as const;

export type TruthOrDareIntensityFilter = 'all' | TruthOrDareIntensity;

export const TRUTH_OR_DARE_INTENSITY_FILTERS: readonly TruthOrDareIntensityFilter[] = [
  'all',
  'light',
  'medium',
  'spicy',
] as const;

export interface TruthOrDarePrompt {
  readonly id: string;
  readonly type: TruthOrDarePromptType;
  readonly intensity: TruthOrDareIntensity;
  readonly prompt: string;
  readonly isCustom?: boolean;
}

export interface TruthOrDarePlayer {
  readonly id: string;
}

export interface TruthOrDareOptions {
  readonly players: readonly TruthOrDarePlayer[];
  readonly ruleset?: TruthOrDareRuleset;
  readonly intensity?: TruthOrDareIntensityFilter;
  readonly hostId?: string;
  readonly rng?: RandomSource;
}

export type TruthOrDarePhase = 'choosing_type' | 'responding' | 'finished';

export type TruthOrDareResponseMode = 'text' | 'voice';

export interface TruthOrDarePublicAnswer {
  readonly playerId: string;
  readonly text: string | null;
  readonly hidden: boolean;
}

export interface TruthOrDareState {
  readonly ruleset: TruthOrDareRuleset;
  readonly intensity: TruthOrDareIntensityFilter;
  readonly hostId: string;
  readonly players: readonly TruthOrDarePlayer[];
  readonly truthDeck: readonly TruthOrDarePrompt[];
  readonly dareDeck: readonly TruthOrDarePrompt[];
  readonly customPrompts: readonly TruthOrDarePrompt[];
  readonly seenPromptIds: readonly string[];
  readonly currentPlayerIndex: number;
  readonly phase: TruthOrDarePhase;
  readonly currentChoice: TruthOrDarePromptType | null;
  readonly currentPrompt: TruthOrDarePrompt | null;
  readonly responseSubmitted: boolean;
  readonly responseMode: TruthOrDareResponseMode | null;
  readonly currentAnswer: { readonly playerId: string; readonly text: string } | null;
  readonly confirmedByIds: readonly string[];
  readonly passTokensByPlayer: Readonly<Record<string, number>>;
  readonly consecutiveTruthsByPlayer: Readonly<Record<string, number>>;
  readonly turnNumber: number;
  readonly turnsCompleted: number;
  readonly turnsPassed: number;
  readonly nextCustomPromptSeq: number;
  readonly endedBy: string | null;
}

export type TruthOrDareAction =
  | {
      readonly type: 'choose_prompt_type';
      readonly playerId: string;
      readonly choice: TruthOrDarePromptType;
    }
  | {
      readonly type: 'submit_answer';
      readonly playerId: string;
      readonly text: string;
      readonly expectedPromptId?: string;
    }
  | {
      readonly type: 'mark_spoken';
      readonly playerId: string;
      readonly expectedPromptId?: string;
    }
  | {
      readonly type: 'confirm_completion';
      readonly playerId: string;
      readonly expectedPromptId?: string;
      readonly force?: boolean;
    }
  | {
      readonly type: 'pass_prompt';
      readonly playerId: string;
      readonly expectedPromptId?: string;
    }
  | {
      readonly type: 'add_custom_prompt';
      readonly playerId: string;
      readonly promptType: TruthOrDarePromptType;
      readonly intensity: TruthOrDareIntensity;
      readonly text: string;
    }
  | {
      readonly type: 'set_tod_intensity';
      readonly playerId: string;
      readonly intensity: TruthOrDareIntensityFilter;
    }
  | {
      readonly type: 'end_session';
      readonly playerId: string;
    };

export type TruthOrDareEvent =
  | {
      readonly type: 'prompt_chosen';
      readonly playerId: string;
      readonly choice: TruthOrDarePromptType;
      readonly promptId: string;
      readonly intensity: TruthOrDareIntensity;
      readonly isCustom: boolean;
    }
  | {
      readonly type: 'tod_answer_submitted';
      readonly playerId: string;
      readonly promptId: string;
      readonly mode: TruthOrDareResponseMode;
    }
  | {
      readonly type: 'completion_confirmed';
      readonly playerId: string;
      readonly promptId: string;
      readonly confirmCount: number;
      readonly requiredCount: number;
    }
  | {
      readonly type: 'turn_completed';
      readonly activePlayerId: string;
      readonly confirmedByPlayerId: string;
      readonly promptId: string;
      readonly nextPlayerId: string;
      readonly byHostOverride: boolean;
    }
  | {
      readonly type: 'turn_passed';
      readonly playerId: string;
      readonly promptId: string;
      readonly tokensRemaining: number;
      readonly nextPlayerId: string;
    }
  | {
      readonly type: 'custom_prompt_added';
      readonly playerId: string;
      readonly promptId: string;
      readonly promptType: TruthOrDarePromptType;
      readonly intensity: TruthOrDareIntensity;
    }
  | {
      readonly type: 'tod_intensity_changed';
      readonly playerId: string;
      readonly intensity: TruthOrDareIntensityFilter;
    }
  | {
      readonly type: 'session_ended';
      readonly playerId: string;
      readonly reason: 'host_ended';
      readonly turnsCompleted: number;
      readonly turnsPassed: number;
    };

export interface TruthOrDarePublicPlayerView {
  readonly id: string;
  readonly seat: number;
  readonly isHost: boolean;
  readonly isActivePlayer: boolean;
  readonly passTokensRemaining: number;
  readonly consecutiveTruths: number;
  readonly mustChooseDare: boolean;
  readonly hasConfirmedCompletion: boolean;
}

export interface TruthOrDarePublicView {
  readonly gameId: 'truth_or_dare';
  readonly ruleset: TruthOrDareRuleset;
  readonly intensity: TruthOrDareIntensityFilter;
  readonly hostId: string;
  readonly viewerId: string | null;
  readonly viewerSeat: number | null;
  readonly phase: TruthOrDarePhase;
  readonly players: readonly TruthOrDarePublicPlayerView[];
  readonly currentPlayerIndex: number;
  readonly currentPlayerId: string;
  readonly mustChooseDare: boolean;
  readonly currentChoice: TruthOrDarePromptType | null;
  readonly currentPrompt: TruthOrDarePrompt | null;
  readonly responseSubmitted: boolean;
  readonly responseMode: TruthOrDareResponseMode | null;
  readonly currentAnswer: TruthOrDarePublicAnswer | null;
  readonly confirmedByIds: readonly string[];
  readonly confirmationsRequired: number;
  readonly turnNumber: number;
  readonly turnsCompleted: number;
  readonly turnsPassed: number;
  readonly customPromptCount: number;
  readonly truthDeckRemaining: number;
  readonly dareDeckRemaining: number;
  readonly endedBy: string | null;
}

export interface TruthOrDareResult {
  readonly endedBy: string | null;
  readonly ruleset: TruthOrDareRuleset;
  readonly intensity: TruthOrDareIntensityFilter;
  readonly turnsCompleted: number;
  readonly turnsPassed: number;
}

export type TruthOrDareErrorCode =
  | 'INVALID_PLAYER_COUNT'
  | 'INVALID_PLAYER_ID'
  | 'DUPLICATE_PLAYER'
  | 'INVALID_INTENSITY'
  | 'INVALID_PROMPT_TYPE'
  | 'INVALID_ANSWER'
  | 'INVALID_CUSTOM_PROMPT'
  | 'CUSTOM_PROMPT_LIMIT_REACHED'
  | 'INVALID_PHASE'
  | 'TRUTH_LIMIT_REACHED'
  | 'NO_PASS_TOKENS'
  | 'RESPONSE_NOT_SUBMITTED'
  | 'STALE_PROMPT'
  | 'SESSION_FINISHED'
  | 'NOT_ALLOWED'
  | 'UNKNOWN_PLAYER';
