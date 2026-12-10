export type DiceRollRecord = {
  readonly sequence: number;
  readonly playerId: string;
  readonly value: number;
  readonly noLegalMove: boolean;
  readonly threeSixes: boolean;
};

export declare function extractDiceRollFromEvents(
  events: readonly {
    readonly type: string;
    readonly playerId?: string;
    readonly value?: number;
    readonly reason?: string;
  }[],
  nextSequence: number,
): DiceRollRecord | null;

export declare function getDockDieValue(params: {
  playerId: string;
  currentPlayerId: string;
  phase: string;
  diceValue: number | null;
  lastDiceRoll: DiceRollRecord | null;
  rollRevealActive: boolean;
}): number | null;

export declare function getCentralDieDisplay(params: {
  diceValue: number | null;
  currentPlayerId: string;
  lastDiceRoll: DiceRollRecord | null;
}): {
  value: number | null;
  playerId: string;
  sequence: number;
};

export declare function formatDiceStatusBanner(params: {
  phase: string;
  currentPlayerId: string;
  currentPlayerName: string | null;
  currentUserId: string;
  diceValue: number | null;
  lastDiceRoll: DiceRollRecord | null;
  lastRollerName: string | null;
  rollRevealActive: boolean;
  rollPending: boolean;
}): string;
