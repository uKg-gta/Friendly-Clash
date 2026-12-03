/** A source of uniform random values in the half-open interval [0, 1). */
export type RandomSource = () => number;

export interface GameTransition<State, Event extends { type: string }> {
  readonly state: State;
  readonly events: readonly Event[];
}

/** Shared contract implemented by every authoritative game rules module. */
export interface GameModule<Options, State, Action, PublicView, Result, Event extends { type: string }> {
  readonly id: string;
  readonly minPlayers: number;
  readonly maxPlayers: number;
  createInitialState(options: Options): State;
  getLegalActions(state: State, playerId: string): readonly Action[];
  applyAction(state: State, action: Action, rng: RandomSource): GameTransition<State, Event>;
  getPublicView(state: State, playerId: string): PublicView;
  isFinished(state: State): boolean;
  getResult(state: State): Result | null;
}
