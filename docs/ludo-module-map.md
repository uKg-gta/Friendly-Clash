# Ludo module map

Friendly Clash keeps two distinct Ludo clients, with one authoritative rules engine for multiplayer.

## Native multiplayer Android game

- `apps/mobile/src/features/rooms/RoomsScreen.tsx`: lobby, invite-code join, reconnect, sound control, turn actions and match-result flow.
- `apps/mobile/src/features/rooms/LudoBoard.tsx`: Skia board rendering, accessible token controls, legal-move highlights and reduced-motion token animation.
- `packages/game-core/src/ludo/board-layout.ts`: pure 15×15 board coordinates derived from the core's four start offsets and token step values.
- `packages/game-core/src/ludo/ludo.ts`: authoritative-compatible rules and public player/spectator views.
- `packages/room-core/src/room.ts`: immutable room transitions, seat allocation, reconnect grace, legal actions and read-only spectator view.
- `packages/protocol/src/messages.ts`: typed player intents and server messages, including the authenticated player/spectator role.
- `apps/cloudflare/src/ludo-room.ts`: SQLite Durable Object, authenticated WebSockets, authoritative game state, event broadcasts, turn deadlines and read-only spectator sessions.

The mobile client is a renderer and intent sender. It does not roll dice, resolve legal moves or decide captures and wins. The Durable Object and shared game core remain authoritative.

## Browser reference prototype

The older local browser prototype remains in `apps/web/ludo/`. The app route in `apps/web/src/features/games/ludo/ludo-page.js` loads `apps/web/ludo/index.html` directly.

- `apps/web/ludo/scripts/config/board.js`: prototype board coordinates and player metadata.
- `apps/web/ludo/scripts/state/game-state.js`: local prototype state.
- `apps/web/ludo/scripts/engine/rules.js`: pure prototype decisions.
- `apps/web/ludo/scripts/controller/game-controller.js`: local controller and UI orchestration.
- `apps/web/ludo/scripts/animations/animations.js`: prototype movement and effects.
- `apps/web/ludo/scripts/rendering/board-renderer.js`: browser canvas renderer.
- `apps/web/ludo/scripts/rendering/dice-renderer.js`: browser dice painter.
- `apps/web/ludo/scripts/ui/interactions.js` and `keyboard-controls.js`: browser pointer and keyboard controls.
- `apps/web/ludo/scripts/audio/sound-engine.js`: browser prototype sound.

The browser prototype is not the multiplayer authority and must not be used as the source of production room state. Native multiplayer work belongs in `apps/mobile`; shared game rules and board mappings belong in `packages/game-core`.
