# Project decisions

- Selected source reference: `G.html` (Midnight & Gold Ludo prototype).
- The older `C.html` prototype is not included in this repository.
- First implementation stage: modular browser prototype, not native Android yet.
- Preserve the selected visual direction while separating markup, styles, configuration, state, rules and audio.
- Existing gameplay rules and Duo layout still require validation; this extraction does not certify them as final.

## Approved product and architecture decisions

- Product vision: Android-first private social gaming app for invited friends; Ludo first, followed by UNO, Carrom and Hide & Seek.
- Product name used in the mission: **Friendly Clash** (final display-name confirmation is still requested below).
- Design direction: Midnight & Gold, with the tokens and interaction requirements in the approved mission.
- Target architecture: npm workspaces with Expo/React Native mobile app, authoritative game backend, pure TypeScript shared game core, Supabase for identity/data, and LiveKit voice later.
- Existing `apps/web` remains a reference PWA and must continue deploying through GitHub Pages; it is not to be extended.
- Server is authoritative for all game state, dice/decks and hidden information. Clients submit intents only.
- Work is phase-gated: one approved phase at a time, with owner approval before starting a new product phase.
- Repository workflow: test before every push, no force-push/history rewrite/deleting refs, and a `phase-N-done` tag after each completed phase.

## Owner decision required to deploy and close Phase 6

- Google-only sign-in, Friendly Clash app display name and Android package ID `com.umang.friendlyclash` were confirmed during Phase 3/4.
- Phase 5 uses Supabase Auth/Postgres for private friendships and Supabase Realtime Presence for friends-only online status. Presence channels are private and use topic-level RLS.

## Phase 6 implementation decisions (2026-12-04)

- The original Node.js/TypeScript Colyseus implementation is preserved in `apps/server` as the completed Phase 6 reference and rollback path.
- The owner selected Cloudflare Durable Objects for the authoritative room backend. Implement the migration additively in `apps/cloudflare` on `phase-6/cloudflare-durable-objects`; do not remove the Colyseus server or modify the Phase 1–5 Supabase schema/features.
- Each room code maps deterministically to a single SQLite-backed Durable Object. The object persists the lobby, seats, options, Ludo core state, reconnect deadlines and turn deadline.
- Use the Durable Object WebSocket Hibernation API. Persist small per-socket identity/rate-limit metadata with WebSocket attachments; always rebuild in-memory session maps after hibernation.
- Continue authenticating with Supabase Auth and the caller's own JWT for profile reads. Store only the Supabase project URL and publishable key as Cloudflare Worker secrets/configuration; never use or commit a Supabase service-role key.
- Preserve server-authoritative dice and legal-action validation through the existing `packages/game-core`; clients send intent messages only.
- The mobile app switches transports through a small adapter so the room screen does not become coupled to the Cloudflare API or the legacy Colyseus SDK.
- No Cloudflare paid service or usage beyond the free allowance is authorized. Deploy after automated checks; verify usage and free limits before relying on a public URL.
- Do not delete, rewrite or repurpose `apps/server`, Phase 1–5 migrations, the existing PWA, or existing tags during the migration.
