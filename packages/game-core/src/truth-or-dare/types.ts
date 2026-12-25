import type { RandomSource } from '../types.js';

export type TruthOrDareIntensity = 'light' | 'medium' | 'spicy';

export const TRUTH_OR_DARE_INTENSITIES: readonly TruthOrDareIntensity[] = ['light', 'medium', 'spicy'] as const;

export type TruthOrDareIntensityFilter = 'all' | TruthOrDareIntensity;

export const TRUTH_OR_DARE_INTENSITY_FILTERS: readonly TruthOrDareIntensityFilter[] = [
  'all',
  'light',
  'medium',
  'spicy',
] as const;

export type TruthOrDarePromptType = 'truth' | 'dare';

export const TRUTH_OR_DARE_PROMPT_TYPES: readonly TruthOrDarePromptType[] = ['truth', 'dare'] as const;

export type TruthOrDareRuleset = 'round_robin';

export const TRUTH_OR_DARE_RULESETS: readonly TruthOrDareRuleset[] = ['round_robin'] as const;

export interface TruthOrDarePrompt {
  readonly id: string;
  readonly type: TruthOrDarePromptType;
  readonly intensity: TruthOrDareIntensity;
  readonly prompt: string;
  readonly isCustom?: boolean;
}

export interface TruthOrDareCustomPromptInput {
  readonly promptType: TruthOrDarePromptType;
  readonly intensity: TruthOrDareIntensity;
  readonly text: string;
}

export interface TruthOrDarePlayer {
  readonly id: string;
}

export interface TruthOrDareOptions {
  readonly players: readonly TruthOrDarePlayer[];
  readonly intensity?: TruthOrDareIntensityFilter;
  readonly hostId?: string;
  readonly customPrompts?: readonly TruthOrDareCustomPromptInput[];
  readonly rng?: RandomSource;
}

export type TruthOrDarePhase = 'choosing_type' | 'awaiting_completion' | 'finished';

export type TruthOrDareCompletionMode = 'text' | 'voice';

export interface TruthOrDareAnswer {
  readonly playerId: string;
  readonly mode: TruthOrDareCompletionMode;
  readonly text: string | null;
}

export interface TruthOrDarePublicAnswer {
  readonly playerId: string;
  readonly mode: TruthOrDareCompletionMode;
  readonly text: string | null;
  readonly hidden: boolean;
}

export interface TruthOrDareState {
  readonly ruleset: TruthOrDareRuleset;
  readonly intensity: TruthOrDareIntensityFilter;
  readonly hostId: string;
  readonly players: readonly TruthOrDarePlayer[];
  readonly customPrompts: readonly TruthOrDarePrompt[];
  readonly nextCustomPromptNumber: number;
  readonly truthDeck: readonly TruthOrDarePrompt[];
  readonly dareDeck: readonly TruthOrDarePrompt[];
  readonly lastTruthPromptId: string | null;
  readonly lastDarePromptId: string | null;
  readonly currentPlayerIndex: number;
  readonly phase: TruthOrDarePhase;
  readonly currentPrompt: TruthOrDarePrompt | null;
  readonly currentAnswer: TruthOrDareAnswer | null;
  readonly completedConfirmationIds: readonly string[];
  readonly consecutiveTruthsByPlayer: Readonly<Record<string, number>>;
  readonly passTokensByPlayer: Readonly<Record<string, number>>;
  readonly turnNumber: number;
  readonly turnsCompleted: number;
  readonly promptsCompleted: number;
  readonly promptsPassed: number;
  readonly truthsCompleted: number;
  readonly daresCompleted: number;
  readonly endedBy: string | null;
}

export type TruthOrDareAction =
  | { readonly type: 'choose_prompt_type'; readonly playerId: string; readonly promptType: TruthOrDarePromptType }
  | {
      readonly type: 'submit_answer';
      readonly playerId: string;
      readonly text: string;
      readonly expectedPromptId?: string;
    }
  | { readonly type: 'mark_spoken'; readonly playerId: string; readonly expectedPromptId?: string }
  | {
      readonly type: 'confirm_completed';
      readonly playerId: string;
      readonly expectedPromptId?: string;
      readonly force?: boolean;
    }
  | { readonly type: 'pass_prompt'; readonly playerId: string; readonly expectedPromptId?: string }
  | {
      readonly type: 'add_custom_prompt';
      readonly playerId: string;
      readonly promptType: TruthOrDarePromptType;
      readonly intensity: TruthOrDareIntensity;
      readonly text: string;
    }
  | { readonly type: 'set_tod_intensity'; readonly playerId: string; readonly intensity: TruthOrDareIntensityFilter }
  | { readonly type: 'end_session'; readonly playerId: string };

export type TruthOrDareEvent =
  | {
      readonly type: 'prompt_drawn';
      readonly playerId: string;
      readonly promptId: string;
      readonly promptType: TruthOrDarePromptType;
      readonly intensity: TruthOrDareIntensity;
      readonly isCustom: boolean;
    }
  | {
      readonly type: 'tod_answer_submitted';
      readonly playerId: string;
      readonly promptId: string;
      readonly mode: TruthOrDareCompletionMode;
    }
  | {
      readonly type: 'tod_voice_done';
      readonly playerId: string;
      readonly promptId: string;
    }
  | {
      readonly type: 'completion_confirmed';
      readonly playerId: string;
      readonly activePlayerId: string;
      readonly promptId: string;
      readonly confirmedCount: number;
      readonly requiredCount: number;
    }
  | {
      readonly type: 'turn_completed';
      readonly playerId: string;
      readonly promptId: string;
      readonly promptType: TruthOrDarePromptType;
      readonly forcedByHost: boolean;
      readonly nextPlayerId: string;
    }
  | {
      readonly type: 'prompt_passed';
      readonly playerId: string;
      readonly promptId: string | null;
      readonly passTokensRemaining: number;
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
      readonly type: 'tod_session_ended';
      readonly playerId: string;
      readonly turnsCompleted: number;
      readonly promptsCompleted: number;
      readonly promptsPassed: number;
    };

export interface TruthOrDarePublicPlayerView {
  readonly id: string;
  readonly seat: number;
  readonly isHost: boolean;
  readonly isCurrentPlayer: boolean;
  readonly passTokensRemaining: number;
  readonly consecutiveTruths: number;
  readonly dareRequired: boolean;
  readonly confirmedCompleted: boolean;
}

export interface TruthOrDarePublicView {
  readonly gameId: 'truth_or_dare';
  readonly ruleset: TruthOrDareRuleset;
  readonly intensity: TruthOrDareIntensityFilter;
  readonly hostId: string;
  readonly viewerId: string | null;
  readonly viewerSeat: number | null;
  readonly players: readonly TruthOrDarePublicPlayerView[];
  readonly currentPlayerIndex: number;
  readonly currentPlayerId: string;
  readonly phase: TruthOrDarePhase;
  readonly currentPrompt: TruthOrDarePrompt | null;
  readonly currentAnswer: TruthOrDarePublicAnswer | null;
  readonly responseReady: boolean;
  readonly dareRequired: boolean;
  readonly completedConfirmationIds: readonly string[];
  readonly confirmationsRequired: number;
  readonly truthDeckRemaining: number;
  readonly dareDeckRemaining: number;
  readonly customPromptsCount: number;
  readonly turnNumber: number;
  readonly roundNumber: number;
  readonly turnsCompleted: number;
  readonly promptsCompleted: number;
  readonly promptsPassed: number;
  readonly truthsCompleted: number;
  readonly daresCompleted: number;
  readonly endedBy: string | null;
}

export interface TruthOrDareResult {
  readonly endedBy: string | null;
  readonly intensity: TruthOrDareIntensityFilter;
  readonly turnsCompleted: number;
  readonly promptsCompleted: number;
  readonly promptsPassed: number;
  readonly truthsCompleted: number;
  readonly daresCompleted: number;
  readonly customPromptsCount: number;
}

export type TruthOrDareErrorCode =
  | 'INVALID_PLAYER_COUNT'
  | 'DUPLICATE_PLAYER'
  | 'INVALID_INTENSITY'
  | 'INVALID_PROMPT_TYPE'
  | 'INVALID_CUSTOM_PROMPT'
  | 'DUPLICATE_CUSTOM_PROMPT'
  | 'CUSTOM_PROMPT_LIMIT_REACHED'
  | 'INVALID_ANSWER'
  | 'INVALID_PHASE'
  | 'TRUTH_LIMIT_REACHED'
  | 'NO_PASS_TOKENS'
  | 'RESPONSE_NOT_SUBMITTED'
  | 'STALE_PROMPT'
  | 'SESSION_FINISHED'
  | 'NOT_ALLOWED'
  | 'UNKNOWN_PLAYER';
