export const GUESS_THE_PERSON_RULESETS = ['classic'] as const;
export type GuessThePersonRuleset = (typeof GUESS_THE_PERSON_RULESETS)[number];
export const DEFAULT_GUESS_THE_PERSON_RULESET: GuessThePersonRuleset = 'classic';

export const GUESS_THE_PERSON_MAX_QUESTION_LENGTH = 120;
export const GUESS_THE_PERSON_MAX_QUESTION_LOG = 60;

export type GuessThePersonSkinTone = 'fair' | 'warm' | 'olive' | 'brown' | 'deep';
export type GuessThePersonHairColor = 'black' | 'brown' | 'blonde' | 'red' | 'gray' | 'bald';
export type GuessThePersonHairStyle = 'short' | 'long' | 'curly' | 'bun' | 'spiky' | 'bald';
export type GuessThePersonShirtColor = 'red' | 'blue' | 'green' | 'yellow' | 'purple' | 'teal';
export type GuessThePersonExpression = 'smile' | 'grin' | 'calm' | 'wink';

export interface GuessThePersonCharacter {
  readonly id: string;
  readonly name: string;
  readonly skinTone: GuessThePersonSkinTone;
  readonly hairColor: GuessThePersonHairColor;
  readonly hairStyle: GuessThePersonHairStyle;
  readonly hasGlasses: boolean;
  readonly hasHat: boolean;
  readonly hasBeard: boolean;
  readonly hasEarrings: boolean;
  readonly shirtColor: GuessThePersonShirtColor;
  readonly expression: GuessThePersonExpression;
  readonly accent: string;
}

export type GuessThePersonPhase = 'choosing_secret' | 'playing' | 'finished';
export type GuessThePersonTurnStage = 'ask_or_guess' | 'answer_question';
export type GuessThePersonFinishReason = 'correct_guess' | 'wrong_guess';

export interface GuessThePersonQuestionEntry {
  readonly id: number;
  readonly askerId: string;
  readonly text: string;
  readonly answer: 'yes' | 'no' | null;
}

export interface GuessThePersonPlayer {
  readonly id: string;
  readonly secretCharacterId: string | null;
  readonly flippedIds: readonly string[];
}

export interface GuessThePersonPlayerStats {
  readonly playerId: string;
  readonly questionsAsked: number;
  readonly questionsAnswered: number;
  readonly charactersFlipped: number;
  readonly correctGuess: number;
}

export interface GuessThePersonLastGuess {
  readonly guesserId: string;
  readonly guessedCharacterId: string;
  readonly correct: boolean;
}

export interface GuessThePersonState {
  readonly gameId: 'guess_the_person';
  readonly ruleset: GuessThePersonRuleset;
  readonly phase: GuessThePersonPhase;
  readonly turnStage: GuessThePersonTurnStage;
  readonly players: readonly GuessThePersonPlayer[];
  readonly currentPlayerIndex: number;
  readonly pendingQuestion: GuessThePersonQuestionEntry | null;
  readonly questionLog: readonly GuessThePersonQuestionEntry[];
  readonly nextQuestionId: number;
  readonly winnerId: string | null;
  readonly finishReason: GuessThePersonFinishReason | null;
  readonly lastGuess: GuessThePersonLastGuess | null;
  readonly turnNumber: number;
  readonly stats: readonly GuessThePersonPlayerStats[];
}

export interface GuessThePersonOptions {
  readonly players: readonly { readonly id: string }[];
  readonly ruleset?: GuessThePersonRuleset;
}

export type GuessThePersonAction =
  | { readonly type: 'select_secret'; readonly playerId: string; readonly characterId: string }
  | { readonly type: 'ask_question'; readonly playerId: string; readonly text: string }
  | { readonly type: 'answer_question'; readonly playerId: string; readonly answer: 'yes' | 'no' }
  | { readonly type: 'toggle_flip'; readonly playerId: string; readonly characterId: string }
  | { readonly type: 'guess_person'; readonly playerId: string; readonly characterId: string };

export type GuessThePersonEvent =
  | { readonly type: 'secret_selected'; readonly playerId: string }
  | { readonly type: 'all_secrets_selected'; readonly firstPlayerId: string }
  | { readonly type: 'question_asked'; readonly questionId: number; readonly askerId: string; readonly text: string }
  | {
      readonly type: 'question_answered';
      readonly questionId: number;
      readonly responderId: string;
      readonly answer: 'yes' | 'no';
      readonly nextPlayerId: string;
    }
  | { readonly type: 'character_flipped'; readonly playerId: string; readonly flippedCount: number }
  | {
      readonly type: 'person_guessed';
      readonly guesserId: string;
      readonly guessedCharacterId: string;
      readonly correct: boolean;
      readonly actualCharacterId: string;
      readonly winnerId: string;
    }
  | { readonly type: 'game_finished'; readonly winnerId: string; readonly reason: GuessThePersonFinishReason };

export interface GuessThePersonPublicPlayerView {
  readonly id: string;
  readonly hasSelectedSecret: boolean;
  readonly flippedCount: number;
  readonly remainingCount: number;
  readonly secretCharacterId: string | null;
}

export interface GuessThePersonPublicView {
  readonly gameId: 'guess_the_person';
  readonly ruleset: GuessThePersonRuleset;
  readonly phase: GuessThePersonPhase;
  readonly turnStage: GuessThePersonTurnStage;
  readonly characters: readonly GuessThePersonCharacter[];
  readonly players: readonly GuessThePersonPublicPlayerView[];
  readonly currentPlayerIndex: number;
  readonly currentPlayerId: string;
  readonly activeResponderId: string | null;
  readonly viewerPlayerId: string | null;
  readonly viewerSecretCharacterId: string | null;
  readonly viewerFlippedIds: readonly string[];
  readonly pendingQuestion: GuessThePersonQuestionEntry | null;
  readonly questionLog: readonly GuessThePersonQuestionEntry[];
  readonly winnerId: string | null;
  readonly finishReason: GuessThePersonFinishReason | null;
  readonly lastGuess: GuessThePersonLastGuess | null;
  readonly turnNumber: number;
}

export interface GuessThePersonStanding {
  readonly playerId: string;
  readonly placement: number;
  readonly won: boolean;
}

export interface GuessThePersonResult {
  readonly winnerId: string;
  readonly reason: GuessThePersonFinishReason;
  readonly standings: readonly GuessThePersonStanding[];
  readonly stats: readonly GuessThePersonPlayerStats[];
}

export type GuessThePersonErrorCode =
  | 'INVALID_PLAYER_COUNT'
  | 'DUPLICATE_PLAYER'
  | 'INVALID_RULESET'
  | 'MATCH_FINISHED'
  | 'INVALID_PHASE'
  | 'NOT_A_PLAYER'
  | 'NOT_YOUR_TURN'
  | 'SECRET_ALREADY_SELECTED'
  | 'UNKNOWN_CHARACTER'
  | 'INVALID_QUESTION'
  | 'INVALID_ANSWER'
  | 'NOT_ALLOWED';

export class GuessThePersonRuleError extends Error {
  readonly code: GuessThePersonErrorCode;

  constructor(code: GuessThePersonErrorCode, message: string) {
    super(message);
    this.name = 'GuessThePersonRuleError';
    this.code = code;
  }
}
