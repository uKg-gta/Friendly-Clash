# Prototype architecture

## Current boundaries

The maintained browser game lives under `apps/web/ludo/` and remains separate from a future native Android application. The HTML file owns markup; CSS and JavaScript are loaded from separate files using ES modules.

- `scripts/config/board.js`: board track, safe-square indices, player configuration and logical coordinate helpers.
- `scripts/state/game-state.js`: in-memory match state and token initialization.
- `scripts/engine/rules.js`: pure legal-move calculation.
- `scripts/controller/game-controller.js`: turn flow, roll handling, move resolution, captures and victory.
- `scripts/animations/animations.js`: token movement choreography and visual effect creation.
- `scripts/rendering/board-renderer.js`: board projection, board cells, tokens and effects.
- `scripts/rendering/dice-renderer.js`: dice drawing.
- `scripts/rendering/animation-loop.js`: frame updates for dice/token animations and board redraw.
- `scripts/ui/game-ui.js`: player cards, HUD, event log, reactions and toast messages.
- `scripts/ui/interactions.js`: pointer, keyboard and control event binding.
- `scripts/audio/sound-engine.js`: synthesized sound effects.
- `scripts/main.js`: composition root only; creates modules and injects dependencies.

- `scripts/ui/keyboard-controls.js`: accessible keyboard selection and movement of highlighted tokens.
- `scripts/ui/victory-modal.js`: victory dialog focus management, keyboard focus trapping and dismissal.

## Change-safety rules

1. Keep game rules independent from DOM and canvas rendering.
2. Add or update automated tests when changing rule calculations.
3. Keep rendering separate from game-state transitions.
4. Do not describe local random dice or simulated logs as online/server-authoritative.
5. Keep modules single-purpose; do not rebuild a giant `index.html` or monolithic script.
6. Run `npm test` before committing. GitHub Actions also runs the test suite for pushes and pull requests to `main`.

## Future production boundary

This remains a browser prototype, not the final Android architecture. A later migration may preserve suitable tested pure rules while replacing the UI. Real multiplayer must use server-owned state and validated commands; browser-side state is not trusted.
