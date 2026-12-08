# ADR 0003: Phase 9 authoritative match results, stats and history

- **Status:** Accepted — owner approved Option A on 2026-12-09
- **Date:** 2026-12-09
- **Scope:** Phase 9 only: persist completed/abandoned match results, derive player statistics, history and accepted-friends leaderboard
- **Decision gate:** The owner approved Option A on 2026-12-09. Implementation is proceeding on the Phase 9 branch; no paid plan or Supabase project billing changes are authorized.

## Context

The room Durable Object is authoritative for game state and match outcomes. The Worker currently has only the Supabase URL and publishable key configured; it must not receive a Supabase secret/service-role key. A WebSocket room may finish after a player disconnects, so the result writer cannot depend on a player's still-live JWT being available at match end.

The connected Supabase project is on the Free plan. The current public schema contains `profiles`, `friendships` and `user_blocks`; those tables have RLS enabled. The connected database measured approximately 13 MB on 2026-12-08. No Phase 9 result tables currently exist.

The required security properties are:
- Only the authoritative server may submit a result.
- A result is accepted only if every recorded player was actually seated in that match and the winner/placements are consistent with the authoritative result.
- Retries, reconnects and duplicate delivery must never count a match twice.
- Clients cannot INSERT, UPDATE or DELETE match results or player result rows.
- Leaderboard aggregates include accepted friends only and exclude blocked users.
- The Worker never holds a Supabase service-role/secret key. Any privileged write boundary is isolated and explicitly approved.

## Free-plan capacity and limits checked 2026-12-09

### Supabase Free

Official published quotas (confirmed again on 2026-12-09):
- Database size: 500 MB per project.
- Edge Function invocations: 500,000 per month.
- Egress: 5 GB uncached plus 5 GB cached per organization per month.
- File storage: 1 GB.
- Free projects may pause after one week of inactivity.
- Edge Function secret limit: 100 secrets per project; each secret may be up to 48 KiB.

Sources:
- [Supabase billing and quotas](https://supabase.com/docs/guides/platform/billing-on-supabase)
- [Supabase Edge Function limits and secrets](https://supabase.com/docs/guides/functions/limits)
- [Supabase Edge Function pricing](https://supabase.com/docs/guides/functions/pricing)
- [Supabase Free plan pricing](https://supabase.com/pricing)
- [Supabase Edge Function authentication](https://supabase.com/docs/guides/functions/auth) — signed webhooks use `auth: 'none'`, then verify the signature and use the server-side `ctx.supabaseAdmin` client.
- [Supabase new API keys](https://supabase.com/docs/guides/getting-started/migrating-to-new-api-keys) — `SUPABASE_SECRET_KEYS` is supplied to Edge Functions; secret keys bypass RLS and must remain backend-only.

Free has no paid overage allowance to rely on. Do not enable paid compute, add-ons, or billing for this phase.

### Cloudflare Workers Free / Durable Objects

The project’s accepted Cloudflare Free-plan ADR records:
- 100,000 Durable Object requests per day.
- 13,000 GB-seconds of Durable Object duration per day.
- 100,000 SQLite rows written per day.
- 5 GB SQLite storage per account; 1 GB per Durable Object on Free.
- Free quota exhaustion causes operations of that type to fail until the daily reset at 00:00 UTC.

Current official documentation checked 2026-12-08 confirms the request, duration and SQLite row-write quotas and that each `setAlarm()` is one row write. Cloudflare's current limits page reports 1 GB per Durable Object on Free.

Sources:
- [Cloudflare Durable Objects pricing](https://developers.cloudflare.com/durable-objects/platform/pricing/)
- [Cloudflare Durable Objects limits](https://developers.cloudflare.com/durable-objects/platform/limits/)
- Existing project ADR: [ADR 0001 — Cloudflare Free plan](0001-cloudflare-free-plan.md)

### Capacity estimate

Workload assumptions (planning estimate, not a benchmark):
- One server-to-server result submission per finished or abandoned match.
- Five logical result rows per four-player match: one `matches` row and four `match_players` rows.
- Budget approximately 10 KB per match including row data, indexes and conservative overhead. This must be measured after the schema is implemented.
- At 500,000 Edge Function invocations/month, the theoretical invocation ceiling is 500,000 match submissions/month if no other functions consume quota.
- At the current approximately 13 MB database size, about 487 MB remains under the 500 MB published database quota. At the conservative 10 KB/match planning assumption, database space supports roughly 48,000 additional matches before accounting for future unrelated growth. Therefore database storage is the earlier modeled constraint, not Edge Function invocations.
- The DO result outbox adds two SQLite row writes for a successful match (insert the pending result, then delete after acknowledgement), plus one row write for each retry/backoff update. Existing room gameplay continues to consume the Phase 6/8 DO quota budget.

This estimate does not promise concurrency, throughput or exact retained-match capacity. Measure actual row/index size, query plans and egress before raising any admission limit. Add pagination and bounded response sizes so history and leaderboard reads do not unnecessarily consume egress. The Durable Object keeps one short-lived `result_outbox` row per result until the signed Edge Function acknowledges it. Successful delivery therefore adds approximately two SQLite writes per match (outbox insert + delete), plus one write per retry/backoff update. Using the Phase 6 320-write and Phase 8 91-write planning estimates, Phase 9 models **approximately 413 DO SQLite row writes per long four-player match** before retries. At 190 matches/day this is 78,470 modeled writes/day (21.5% below the 100,000 daily quota before other account usage). The 190/day figure remains provisional and is not an admission limit.

## Result-writer options

### Option A — Supabase Edge Function with an HMAC-signed Worker payload (recommended)

The Durable Object submits the final authoritative result to a dedicated Supabase Edge Function over HTTPS. The Worker holds only a dedicated HMAC signing secret (not a Supabase API secret); the Edge Function holds the Supabase secret key in its own server-side secret store.

The Edge Function:
1. Verifies an HMAC signature over the exact canonical request body, timestamp and unique request identifier.
2. Rejects stale timestamps and malformed payloads; use a short replay window.
3. Validates room/match identity, participant count, unique participant IDs, seat/colour assignments, placements, winner consistency and allowed status.
4. Uses a server-side Supabase client with its secret key to call a narrowly scoped database function or transaction. The secret key never leaves Supabase.
5. Enforces idempotency on a unique match identifier and returns the prior result on a legitimate retry.
6. Logs only non-sensitive correlation metadata; never logs signing secrets or full auth material.

**Security trade-offs:** A compromised Worker signing secret could submit forged results, so it must be stored as a Worker secret, rotated, and scoped to this single endpoint. HMAC proves the request came from a holder of the secret; it does not prove that the submitted game result is true. The Edge Function must still validate structure and the database must enforce idempotency and participant integrity. A replayed request must not double-count a match. Keep the Edge Function's Supabase secret key isolated from the Worker.

**Plan impact:** One Edge Function invocation per match; within the Free quota at the modeled scale. No additional paid Cloudflare or Supabase product is required.

### Option B — Dedicated PostgreSQL result-writer role and narrow RPC

Create a dedicated Postgres role/credential that can execute only a narrowly scoped result-writing function. The Worker connects through a supported secure database connection path (for example, a Hyperdrive binding) using that credential; the function performs all validation and inserts atomically. The role must have no general table read/write privileges and no access to unrelated schemas.

**Security trade-offs:** The Worker still holds a database credential, although it is not the Supabase service-role key. A leaked credential could call the allowed RPC, so the RPC must validate the entire result and remain the only granted operation. Direct database connectivity, connection management and credential rotation add operational complexity. A `SECURITY DEFINER` function must use an empty/fixed `search_path`, schema-qualify objects, revoke default EXECUTE grants from `PUBLIC`/unneeded roles, and grant execution only to the dedicated role.

**Plan impact:** No Edge Function invocation quota consumed for result writes. Uses existing Postgres/Cloudflare connectivity, but adds a secret and connection path to maintain.

### Option C — Require a player JWT to write at match end

Have a seated player's Supabase JWT accompany the result and write under that player's RLS identity.

**Security trade-offs:** This does not reliably work when the final player disconnects, the match ends after a timeout, or the room is recovering without an active authenticated client. A player-controlled client cannot be trusted to submit a global authoritative result. Letting a player write all participants' rows also creates an unsafe authorization boundary unless a separate server-verifiable proof is introduced.

**Decision:** Reject as the primary result-writer design. It does not meet reliable server-authoritative match completion.

## Recommendation

Choose **Option A: HMAC-signed Worker-to-Supabase Edge Function**.

It keeps the Supabase secret key inside Supabase, requires no Cloudflare-to-Postgres connection or database credential in the Worker, supports results after players disconnect, and fits the published Free invocation quota at the modeled scale. The signing secret is a separate, narrowly scoped credential and is not a Supabase service-role key.

This is a proposed exception to the default rule that Worker Supabase calls use a player's own JWT. The Worker would call only this dedicated Edge Function with a signed server-to-server payload; it would not make privileged Supabase REST or database calls directly. **Do not implement this exception unless the owner explicitly approves this ADR.**

## Proposed data and authorization model (after approval)

- `matches`: UUID primary key; game; room code; nullable started timestamp (null only for legacy active rooms whose start time predates Phase 9), required ended timestamp; status `finished` or `abandoned`; authoritative result summary; unique server-generated match identifier for idempotency.
- `match_players`: match ID, user ID, seat/colour, placement, won flag and per-player stats. Unique constraint on `(match_id, user_id)`; foreign key to `matches`.
- Insert the match and all participant rows in one transaction. A retry with the same match identifier returns the existing committed result and never inserts duplicate player rows.
- Validate that the winner is one of the match participants; enforce one winner for a finished match when the game rules produce a winner. Abandoned matches have status `abandoned`, no winner and do not increment wins or streaks. A result is persisted only for a match with at least two seated participants; empty lobbies are excluded. Older active rooms restored after a Worker upgrade are still recorded, but their unknown start time remains null rather than being guessed.
- Client roles receive SELECT only through RLS policies that scope history to the authenticated user's own rows. Revoke client INSERT/UPDATE/DELETE privileges on both result tables.
- Derive played, won, win-rate, current streak and best streak from committed match/player rows (or a transactionally maintained aggregate if profiling later justifies it). Define streak ordering by `ended_at` and a stable match ID tie-breaker.
- Expose friends leaderboard only through a view or RPC that joins accepted friendships and excludes either-direction blocks. Do not expose raw result rows for other users through broad policies.
- History uses stable cursor pagination, ordered by `ended_at DESC` and match ID.

Supabase recommends preferring `SECURITY INVOKER`; if a narrowly scoped `SECURITY DEFINER` function is necessary, pin `search_path`, schema-qualify all objects, and explicitly restrict EXECUTE privileges. Any leaderboard function must independently enforce accepted-friend and block filtering.

Relevant official guidance:
- [Supabase database functions and SECURITY DEFINER guidance](https://supabase.com/docs/guides/database/functions)
- [Supabase RLS guidance](https://supabase.com/docs/guides/database/postgres/row-level-security)
- [Supabase Edge Function authentication patterns](https://supabase.com/docs/guides/functions/auth)
- [Supabase Edge Function secrets](https://supabase.com/docs/guides/functions/secrets)

## Deployment secret setup

Before production deployment, create one random high-entropy HMAC value of at least 32 characters and store the exact same value in these secret stores:

- GitHub repository Actions secret `RESULTS_HMAC_SECRET` — the existing main-branch Cloudflare deployment workflow writes it into the ignored `.dev.vars` file for deployment.
- Supabase Edge Function secret `FRIENDLY_CLASH_RESULTS_HMAC_SECRET` — available only to the `record-match-result` function at runtime.

Do not commit either value, put it in `apps/mobile/app.json`, or expose it to clients. Rotating it requires updating both stores before new result submissions can be accepted. The Worker deployment workflow now fails closed if the GitHub secret is missing or shorter than 32 characters.

## Consequences and unresolved implementation details

- The code changes are in PR #33. Production migrations and Edge Function/Worker deployment remain separate operational steps after merge and secret configuration.
- Before implementation, settle the exact per-player stats payload and what constitutes a started match.
- Define a bounded retention/export policy before history approaches the 500 MB database cap.
- Verify current library/API versions from official docs during implementation.
- Add a Phase 9 QA checklist and tests as implementation work; owner performs real-device QA and confirms before tagging `phase-9-done`.
- Never claim physical-device verification without the owner's confirmation.

## Approval requested

Approve or reject **Option A** and the proposed result/abandoned-match semantics. Phase 9 implementation remains blocked until the owner approves.
