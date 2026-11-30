import test from 'node:test';
import assert from 'node:assert/strict';
import { TRACK, PLAYERS, getLogicalCoords, getTrackIndex } from '../apps/web/ludo/scripts/config/board.js';
import { computeLegalMoves } from '../apps/web/ludo/scripts/engine/rules.js';
import { createAnimations } from '../apps/web/ludo/scripts/animations/animations.js';
import { SoundEngine } from '../apps/web/ludo/scripts/audio/sound-engine.js';
import { createBoardRenderer } from '../apps/web/ludo/scripts/rendering/board-renderer.js';
import { createDiceRenderer } from '../apps/web/ludo/scripts/rendering/dice-renderer.js';
import { createAnimationLoop } from '../apps/web/ludo/scripts/rendering/animation-loop.js';
import { createGameUI } from '../apps/web/ludo/scripts/ui/game-ui.js';
import { bindInteractions } from '../apps/web/ludo/scripts/ui/interactions.js';
import { createGameController } from '../apps/web/ludo/scripts/controller/game-controller.js';

test('deployed Ludo modules expose their expected exports', () => {
  assert.equal(TRACK.length, 52);
  assert.equal(PLAYERS.length, 4);
  assert.equal(typeof getLogicalCoords, 'function');
  assert.equal(typeof getTrackIndex, 'function');
  assert.equal(typeof computeLegalMoves, 'function');
  assert.equal(typeof createAnimations, 'function');
  assert.equal(typeof SoundEngine, 'function');
  assert.equal(typeof createBoardRenderer, 'function');
  assert.equal(typeof createDiceRenderer, 'function');
  assert.equal(typeof createAnimationLoop, 'function');
  assert.equal(typeof createGameUI, 'function');
  assert.equal(typeof bindInteractions, 'function');
  assert.equal(typeof createGameController, 'function');
});
