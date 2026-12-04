# Friendly Clash Cloudflare room server

This is the new authoritative Ludo backend, implemented with Cloudflare Workers and one SQLite-backed Durable Object per private room. It is being introduced alongside the existing Colyseus server; the old server is retained as a rollback path until Cloudflare passes integrated testing.

## Configuration

Copy `.dev.vars.example` to `.dev.vars` and set the Supabase project URL and publishable key. The file is git-ignored and is used for local development and by the deploy script's `--secrets-file` option. Do not commit it. The Worker verifies access tokens through Supabase Auth `/auth/v1/user`, then reads the authenticated player's own profile using the same JWT and existing profile RLS. No service-role key is used.

## Local development

From the repository root:

```bash
npm install
npm run dev --workspace @friendly-clash/cloudflare
```

The Worker exposes `GET /health`, `POST /api/rooms` and `GET /api/rooms/:code/connect` (WebSocket upgrade).

## Tests and deployment

```bash
npm run test --workspace @friendly-clash/cloudflare
npm run typecheck --workspace @friendly-clash/cloudflare
npm run build --workspace @friendly-clash/cloudflare
```

The project uses the Cloudflare CLI `cf` and `cloudflare.config.ts`, not Wrangler configuration. Configure the two required Worker secrets in Cloudflare before deploying, then run:

```bash
cp apps/cloudflare/.dev.vars.example apps/cloudflare/.dev.vars
# Edit apps/cloudflare/.dev.vars with the connected Supabase project's values.
npm run deploy --workspace @friendly-clash/cloudflare
```

Room snapshots, seats, Ludo state, turn deadlines and reconnect deadlines are persisted to each Durable Object's SQLite storage. WebSockets use Cloudflare's Hibernation API so idle connected rooms can hibernate.
