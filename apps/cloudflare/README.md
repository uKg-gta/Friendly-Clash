# Friendly Clash Cloudflare room server

This is the authoritative Ludo backend, implemented with Cloudflare Workers and one SQLite-backed Durable Object per private room. The existing Colyseus server remains available as a rollback/reference implementation.

## Configuration

Copy `.dev.vars.example` to `.dev.vars` and set the Supabase project URL and publishable key. The file is git-ignored and is used for local development and deployment secrets. Do not commit it. The Worker verifies access tokens through Supabase Auth `/auth/v1/user`, then reads the authenticated player's own profile using the same JWT and existing profile RLS. No service-role key is used.

## Phase 9 result-signing secret

The production Worker must have the `RESULTS_HMAC_SECRET` binding. Configure the same high-entropy value (at least 32 characters) in both secret stores:

- GitHub Actions repository secret: `RESULTS_HMAC_SECRET`
- Supabase Edge Function secret: `FRIENDLY_CLASH_RESULTS_HMAC_SECRET`

The deployment workflow reads the GitHub Actions value and installs it as a Cloudflare Worker secret during deployment. Never put this value in `.dev.vars.example`, mobile configuration, source control, or chat.

## Local development

From the repository root:

```bash
npm install
npm run dev --workspace @friendly-clash/cloudflare
```

The Worker exposes `GET /health`, `POST /api/rooms` and `GET /api/rooms/:code/connect` (WebSocket upgrade). The health response includes the deployed commit in `version` and `gitCommitSha`.

## Tests

```bash
npm run test --workspace @friendly-clash/cloudflare
npm run typecheck --workspace @friendly-clash/cloudflare
npm run build --workspace @friendly-clash/cloudflare
```

## Deploy the latest `main` Worker manually

This repository uses Cloudflare's `cf` CLI with `cloudflare.config.ts`, not Wrangler. The `cf deploy` command does not accept Wrangler's `--var` flag. Instead, the typed Worker environment binding reads `GIT_COMMIT_SHA` from the process environment at build/deploy time.

From the repository root:

```bash
git switch main
git pull --ff-only
npm ci
cp apps/cloudflare/.dev.vars.example apps/cloudflare/.dev.vars
# Edit apps/cloudflare/.dev.vars with the production Supabase URL and publishable key.
GIT_COMMIT_SHA="$(git rev-parse HEAD)" npm run deploy --workspace @friendly-clash/cloudflare
```

The deploy script reads the `.dev.vars` secrets file and injects the commit SHA using the `GIT_COMMIT_SHA` process environment variable. Do not commit `.dev.vars`.

The `Deploy Friendly Clash Cloudflare Worker` workflow runs on relevant pushes to `main` and can be run manually with GitHub Actions → **Deploy Friendly Clash Cloudflare Worker** → **Run workflow**. Add this repository Actions secret:

- `CLOUDFLARE_API_TOKEN` — an API token scoped to deploy this Worker.

The workflow reads the public Supabase project URL and publishable key from `apps/mobile/app.json` (the same canonical values shipped in the mobile app), writes them to the ignored `.dev.vars` file for Cloudflare's secret-binding deployment, runs a `cf deploy --dry-run`, then deploys with `GIT_COMMIT_SHA=${GITHUB_SHA}`. The Cloudflare API token remains a required secret and is never written to the repository.

The deploy script uses `cf deploy --force` intentionally. This Worker was originally uploaded through Cloudflare's script API, and `cf` otherwise blocks the first repository-managed deploy in non-interactive CI. Before enabling this override, the live Worker configuration was compared with `cloudflare.config.ts`: the `LudoRoom` SQLite Durable Object export, compatibility date and flag, standard usage model, and observability settings match. **Treat `cloudflare.config.ts` as the source of truth**; dashboard or script-API configuration edits that are not represented in the repository can be overwritten by deployment.

## Free-plan compatibility

The Worker retains its existing SQLite-backed Durable Object configuration. The deployment workflow adds no paid-only plan settings, CPU overrides, or paid-only products. Cloudflare account plan and billing remain controlled in the Cloudflare account, not by this workflow.

Room snapshots, seats, Ludo state, turn deadlines and reconnect deadlines are persisted to each Durable Object's SQLite storage. WebSockets use Cloudflare's Hibernation API so idle connected rooms can hibernate.
