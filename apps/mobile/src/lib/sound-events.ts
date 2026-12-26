import type { RoomGameEvent } from '@friendly-clash/protocol';

export type GameSoundKey =
  | 'ludo_dice_roll'
  | 'ludo_pawn_hop'
  | 'ludo_capture'
  | 'carrom_strike'
  | 'carrom_pocket'
  | 'carrom_foul'
  | 'uno_card_play'
  | 'uno_card_draw'
  | 'uno_action'
  | 'uno_shout'
  | 'card_flip'
  | 'chime_positive'
  | 'social_pop'
  | 'victory_fanfare';

export const GAME_SOUND_FILES: Readonly<Record<GameSoundKey, string>> = {
  ludo_dice_roll: 'ludo-dice-roll.wav',
  ludo_pawn_hop: 'ludo-pawn-hop.wav',
  ludo_capture: 'ludo-capture.wav',
  carrom_strike: 'carrom-strike.wav',
  carrom_pocket: 'carrom-pocket.wav',
  carrom_foul: 'carrom-foul.wav',
  uno_card_play: 'uno-card-play.wav',
  uno_card_draw: 'uno-card-draw.wav',
  uno_action: 'uno-action.wav',
  uno_shout: 'uno-shout.wav',
  card_flip: 'card-flip.wav',
  chime_positive: 'chime-positive.wav',
  social_pop: 'social-pop.wav',
  victory_fanfare: 'victory-fanfare.wav',
};

/**
 * Picks the highest-priority sound cue for a batch of server-authoritative game events.
 * Works across Ludo, UNO, Carrom, and Conversation Cards.
 */
export function pickSoundForGameEvents(events: readonly RoomGameEvent[]): GameSoundKey | null {
  if (!events || events.length === 0) return null;

  // 1. Victory / session end
  if (events.some((e) => e.type === 'game_won' || e.type === 'match_finished' || e.type === 'game_finished'))
    return 'victory_fanfare';

  // 2. High-impact game milestones
  if (events.some((e) => e.type === 'uno_shouted')) return 'uno_shout';
  if (events.some((e) => e.type === 'token_captured')) return 'ludo_capture';
  if (events.some((e) => e.type === 'queen_covered' || e.type === 'queen_pocketed')) return 'chime_positive';
  if (events.some((e) => e.type === 'foul_committed')) return 'carrom_foul';

  // 3. Carrom shot (pocket drop vs striker strike)
  for (const event of events) {
    if (event.type === 'shot_taken') {
      if (event.pocketedPieceIds.length > 0) {
        return 'carrom_pocket';
      }
      return 'carrom_strike';
    }
  }

  // 4. Ludo actions
  if (events.some((e) => e.type === 'extra_turn' && e.reason === 'home')) {
    return 'chime_positive';
  }
  if (events.some((e) => e.type === 'dice_rolled')) return 'ludo_dice_roll';
  if (events.some((e) => e.type === 'token_moved')) return 'ludo_pawn_hop';

  // 5. UNO actions
  if (events.some((e) => e.type === 'player_skipped' || e.type === 'direction_reversed')) return 'uno_action';
  if (events.some((e) => e.type === 'card_played')) return 'uno_card_play';
  if (events.some((e) => e.type === 'cards_drawn' || e.type === 'turn_passed')) return 'uno_card_draw';

  // 6. Conversation Cards actions
  if (events.some((e) => e.type === 'pack_changed' || e.type === 'answers_revealed')) return 'chime_positive';
  if (events.some((e) => e.type === 'card_advanced' || e.type === 'card_skipped')) return 'card_flip';
  if (
    events.some(
      (e) =>
        e.type === 'answer_submitted' ||
        e.type === 'next_ready_updated' ||
        e.type === 'skip_vote_updated' ||
        e.type === 'speaker_marked_done',
    )
  ) {
    return 'social_pop';
  }
  if (events.some((e) => e.type === 'session_ended')) return 'victory_fanfare';

  // 7. Scribble actions
  if (events.some((e) => e.type === 'word_guessed')) return 'chime_positive';
  if (events.some((e) => e.type === 'word_chosen' || e.type === 'hint_revealed' || e.type === 'turn_started')) {
    return 'card_flip';
  }
  if (events.some((e) => e.type === 'guess_submitted' && e.status === 'close')) return 'social_pop';

  // 8. Guess the Person actions
  if (events.some((e) => e.type === 'person_guessed')) return 'victory_fanfare';
  if (events.some((e) => e.type === 'all_secrets_selected' || e.type === 'question_answered')) return 'chime_positive';
  if (events.some((e) => e.type === 'secret_selected' || e.type === 'character_flipped')) return 'card_flip';
  if (events.some((e) => e.type === 'question_asked')) return 'social_pop';

  // 9. Darts actions
  if (events.some((e) => e.type === 'turn_busted')) return 'carrom_foul';
  for (const event of events) {
    if (event.type === 'dart_thrown') {
      if (event.throwRecord.ring === 'bullseye' || event.throwRecord.ring === 'triple') {
        return 'chime_positive';
      }
      if (event.throwRecord.points > 0) {
        return 'carrom_pocket';
      }
      return 'carrom_strike';
    }
  }
  if (events.some((e) => e.type === 'turn_ended')) return 'card_flip';

  // 10. Truth or Dare actions
  if (events.some((e) => e.type === 'tod_session_ended')) return 'victory_fanfare';
  if (
    events.some(
      (e) => e.type === 'turn_completed' || e.type === 'custom_prompt_added' || e.type === 'tod_intensity_changed',
    )
  ) {
    return 'chime_positive';
  }
  if (events.some((e) => e.type === 'prompt_drawn' || e.type === 'prompt_passed')) return 'card_flip';
  if (
    events.some(
      (e) => e.type === 'tod_answer_submitted' || e.type === 'tod_voice_done' || e.type === 'completion_confirmed',
    )
  ) {
    return 'social_pop';
  }

  // 11. Pen Fight actions
  if (events.some((e) => e.type === 'round_won')) return 'chime_positive';
  if (events.some((e) => e.type === 'pen_knocked_off')) return 'carrom_pocket';
  if (events.some((e) => e.type === 'pen_collided' || e.type === 'pen_flicked')) return 'carrom_strike';
  if (events.some((e) => e.type === 'round_draw')) return 'card_flip';
  if (events.some((e) => e.type === 'pen_skin_selected')) return 'social_pop';

  return null;
}
