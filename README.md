# Friendly-Clash

A private social gaming project for invited friends. This repository currently contains a modular browser prototype of Ludo. It is a development reference, not the production multiplayer app.

## Run locally

Use a local static server from the repository root (ES modules require HTTP):

```bash
python -m http.server 8000
```

Open `http://localhost:8000/apps/web/ludo/`.

Run automated checks:

```bash
npm test
```

## Ludo prototype structure

The maintained game lives in `apps/web/ludo/`:

- `index.html` and `styles/` — game page, design tokens, layout, components and responsive rules.
- `scripts/config/` — logical board geometry and player definitions.
- `scripts/state/` — in-memory local game state.
- `scripts/engine/` — pure Ludo rule calculations and move planning.
- `scripts/controller/` — local turn flow, dice rolls, move application, captures and victory.
- `scripts/animations/` — token movement and visual effects.
- `scripts/rendering/` — board, dice and animation frame rendering.
- `scripts/ui/` — HUD, player cards and input event binding.
- `scripts/audio/` — synthesized sound effects.
- `scripts/main.js` — composition root that wires modules together.

See [the module map](docs/ludo-module-map.md) and [architecture notes](docs/architecture.md).

## Change-safety

- Keep gameplay rules independent of DOM and canvas.
- Add or update tests when changing rule calculations.
- Run `npm test` before committing.
- GitHub Actions runs the same test command on pushes and pull requests to `main`.

## Current limitations

- Dice results and game state are local to this browser prototype.
- The event log is a local demo log; there is no online multiplayer server or server-side authority.
- Duo mode remains a visual preview, not a validated two-player implementation.
- There is no authentication, friend service, persistence or production backend.

UI labels and event messages describe local prototype behavior only; they do not indicate a server-confirmed game state.
