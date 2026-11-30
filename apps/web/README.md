# Friendly Clash Web App

The PWA-first application shell. It is organised by responsibility: app composition, shared components, individual feature pages, PWA lifecycle, and separate style layers.

## Run locally
From the repository root:
```bash
python -m http.server 8000 --directory apps/web
```
Open `http://localhost:8000`.

## Structure
- `index.html`: document shell only.
- `src/main.js`: application entry point.
- `src/app/`: app composition, routing and shell.
- `src/components/`: reusable interface components.
- `src/features/<feature>/`: page modules grouped by feature.
- `src/pwa/`: service-worker registration.
- `styles/`: design tokens, base, layout, components, pages and responsive rules.
- `assets/icons/`: install icon assets.
- `manifest.webmanifest` and `sw.js`: install metadata and offline app shell.

This is an interface foundation, not an online multiplayer application. Friend services, authentication, persistent data and game server integration are not implemented yet.