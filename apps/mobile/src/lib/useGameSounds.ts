import { useCallback, type MutableRefObject } from 'react';
import { useAudioPlayer } from 'expo-audio';
import ludoDiceRollSound from '../../assets/sounds/ludo-dice-roll.wav';
import ludoPawnHopSound from '../../assets/sounds/ludo-pawn-hop.wav';
import ludoCaptureSound from '../../assets/sounds/ludo-capture.wav';
import carromStrikeSound from '../../assets/sounds/carrom-strike.wav';
import carromPocketSound from '../../assets/sounds/carrom-pocket.wav';
import carromFoulSound from '../../assets/sounds/carrom-foul.wav';
import unoCardPlaySound from '../../assets/sounds/uno-card-play.wav';
import unoCardDrawSound from '../../assets/sounds/uno-card-draw.wav';
import unoActionSound from '../../assets/sounds/uno-action.wav';
import unoShoutSound from '../../assets/sounds/uno-shout.wav';
import cardFlipSound from '../../assets/sounds/card-flip.wav';
import chimePositiveSound from '../../assets/sounds/chime-positive.wav';
import socialPopSound from '../../assets/sounds/social-pop.wav';
import victoryFanfareSound from '../../assets/sounds/victory-fanfare.wav';
import type { GameSoundKey } from './sound-events';

/**
 * Preloads bundled offline WAV SFX across all four games via expo-audio.
 * Playback is always best-effort and never blocks gameplay or voice chat.
 */
export function useGameSounds(soundEnabledRef: MutableRefObject<boolean>): (key: GameSoundKey) => void {
  const ludoDiceRoll = useAudioPlayer(ludoDiceRollSound);
  const ludoPawnHop = useAudioPlayer(ludoPawnHopSound);
  const ludoCapture = useAudioPlayer(ludoCaptureSound);
  const carromStrike = useAudioPlayer(carromStrikeSound);
  const carromPocket = useAudioPlayer(carromPocketSound);
  const carromFoul = useAudioPlayer(carromFoulSound);
  const unoCardPlay = useAudioPlayer(unoCardPlaySound);
  const unoCardDraw = useAudioPlayer(unoCardDrawSound);
  const unoAction = useAudioPlayer(unoActionSound);
  const unoShout = useAudioPlayer(unoShoutSound);
  const cardFlip = useAudioPlayer(cardFlipSound);
  const chimePositive = useAudioPlayer(chimePositiveSound);
  const socialPop = useAudioPlayer(socialPopSound);
  const victoryFanfare = useAudioPlayer(victoryFanfareSound);

  return useCallback(
    (key: GameSoundKey) => {
      if (!soundEnabledRef.current) return;
      const players: Record<GameSoundKey, ReturnType<typeof useAudioPlayer>> = {
        ludo_dice_roll: ludoDiceRoll,
        ludo_pawn_hop: ludoPawnHop,
        ludo_capture: ludoCapture,
        carrom_strike: carromStrike,
        carrom_pocket: carromPocket,
        carrom_foul: carromFoul,
        uno_card_play: unoCardPlay,
        uno_card_draw: unoCardDraw,
        uno_action: unoAction,
        uno_shout: unoShout,
        card_flip: cardFlip,
        chime_positive: chimePositive,
        social_pop: socialPop,
        victory_fanfare: victoryFanfare,
      };
      const player = players[key];
      if (!player) return;
      try {
        player.seekTo(0);
        player.play();
      } catch {
        // Audio is best-effort; never block a server-authoritative action.
      }
    },
    [
      soundEnabledRef,
      ludoDiceRoll,
      ludoPawnHop,
      ludoCapture,
      carromStrike,
      carromPocket,
      carromFoul,
      unoCardPlay,
      unoCardDraw,
      unoAction,
      unoShout,
      cardFlip,
      chimePositive,
      socialPop,
      victoryFanfare,
    ],
  );
}
