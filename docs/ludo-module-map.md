# Ludo module map

The maintained Ludo game lives exclusively in `apps/web/ludo/`. The app route in `apps/web/src/features/games/ludo/ludo-page.js` loads `apps/web/ludo/index.html` directly. There is no second prototype copy to edit or keep in sync.

## Module responsibilities

- `apps/web/ludo/scripts/config/board.js`: logical board coordinates, player metadata and track helpers.
- `apps/web/ludo/scripts/state/game-state.js`: local game state.
- `apps/web/ludo/scripts/engine/rules.js`: pure gameplay decisions: legal moves, roll consequences, move/capture plans, extra-turn resolution and next-turn selection. It has no DOM, audio, timer or animation dependencies.
- `apps/web/ludo/scripts/controller/game-controller.js`: applies engine decisions to local state and coordinates UI, dice, timers, captures, animation and victory effects.
- `apps/web/ludo/scripts/animations/animations.js`: token movement choreography and particle-effect creation.
- `apps/web/ludo/scripts/rendering/board-renderer.js`: canvas board, perspective projection, token rendering and effects.
- `apps/web/ludo/scripts/rendering/dice-renderer.js`: ivory dice painter.
- `apps/web/ludo/scripts/rendering/animation-loop.js`: frame updates for dice/token animations and board redraw.
- `apps/web/ludo/scripts/ui/game-ui.js`: player cards, HUD, event log, reactions and toast messages.
- `apps/web/ludo/scripts/ui/interactions.js`: pointer and control event binding.
- `apps/web/ludo/scripts/ui/keyboard-controls.js`: accessible keyboard selection and movement of highlighted tokens.
- `apps/web/ludo/scripts/ui/victory-modal.js`: victory dialog focus management, keyboard focus trapping and dismissal.
- `apps/web/ludo/scripts/audio/sound-engine.js`: synthesized sound effects.
- `apps/web/ludo/scripts/main.js`: composition root; wires modules together.

## Runtime boundary

The current game is a local browser implementation: dice results are generated in the browser and the event log is simulated. These modules are not a production multiplayer authority. Real online play will require server-owned game state and validated commands.

## Source-of-truth rule

Make all Ludo implementation changes under `apps/web/ludo/`. The application entry point and integration tests must resolve to that directory. Do not recreate a parallel `prototype/ludo/` tree.
