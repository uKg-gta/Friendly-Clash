# ADR 0001: Cloudflare Workers Free plan for private multiplayer rooms

- **Status:** Accepted for Phase 6 prototype and a small, private beta
- **Date:** 2026-12-05
- **Scope:** Private invite-code Ludo rooms implemented with Workers and SQLite-backed Durable Objects

## Context

Friendly Clash needs a small authoritative room service with one coordination boundary per room, WebSockets, durable room state and turn/reconnect alarms. The project explicitly excludes paid infrastructure and must not silently move to a billable plan.

## Decision

Use the Workers Free plan with SQLite-backed Durable Objects only. Keep one Durable Object instance per invite room, use the WebSocket Hibernation API, persist one current room snapshot in the object's SQLite storage, and use Durable Object alarms for turn and reconnect deadlines. Do not enable a paid plan, provision extra Cloudflare products, or deploy as part of this checkpoint.

The Free plan is suitable for development and a constrained private beta, not an unlimited public launch. When a Free quota is exceeded, Cloudflare documents that operations of that type fail until the daily reset at 00:00 UTC. Treat quota exhaustion as a service-capacity error; never assume overage billing or automatic upgrade.

## Documented quota envelope

The following are the published Free-plan values checked on 2026-12-05. They are account-level limits unless stated otherwise; usage from other Workers and Durable Objects in the same account consumes the same allowance.

| Resource | Free allowance relevant to this service |
|---|---:|
| Durable Object requests | 100,000 per day |
| Durable Object duration | 13,000 GB-seconds per day |
| SQLite rows written | 100,000 per day |
| Durable Object SQLite storage | 5 GB per account |
| SQLite storage for one object | 1 GB on Free |
| Durable Object classes | 100 per account |
| SQLite-backed Durable Objects | Supported on Free; key-value-backed Durable Objects are not |

Cloudflare's pricing documentation also states that each `setAlarm()` call counts as one SQL row written. Incoming WebSocket messages are metered at one request per 20 messages; outgoing WebSocket messages are not counted against that request dimension. Hibernatable WebSockets are important because idle hibernated sockets avoid ongoing active-duration charges.

Sources:
- [Durable Objects pricing](https://developers.cloudflare.com/durable-objects/platform/pricing/)
- [Durable Objects limits](https://developers.cloudflare.com/durable-objects/platform/limits/)
- [Durable Objects FAQ — per-object Free storage cap](https://developers.cloudflare.com/durable-objects/reference/faq/)

## Capacity estimate (workload model, not a promise)

The current implementation writes a room snapshot when it accepts a game action. While the turn timer is enabled it also reschedules the next alarm; Cloudflare counts each `setAlarm()` as one SQL row written. A timeout alarm that auto-plays a turn commits a new snapshot and schedules the next alarm as well.

Planning scenario for one relatively long four-player match:

- 50 completed player turns.
- Approximately two inbound game intents per turn (roll and move): 100 intents.
- One snapshot write plus one alarm write per accepted intent while a turn deadline remains active: approximately 200 writes.
- Up to one timeout alarm per turn, each with a snapshot write and a new alarm: approximately 100 writes.
- Room creation, seat joins, ready/start transitions and disconnect bookkeeping: budget approximately 20 further writes.

**Planning total: approximately 320 SQL rows written per long match.** This is deliberately a high-side scenario, not a measured average. At 100,000 rows written per day, the mathematical ceiling would be about 312 such matches/day if this application were the account's only writer. Use **250 long matches/day as a provisional planning guardrail** (about 80,000 modeled writes, leaving 20% headroom). Other account usage, extra reconnects, retries, and different match lengths reduce that allowance. The guardrail is not a concurrency or performance guarantee.

In the same scenario, 100 inbound game messages consume about five request units under the 20:1 WebSocket metering rule. Add roughly four connection fetches, a room initialization RPC and up to 50 alarm invocations: request usage is still materially below the SQL-write estimate, so **SQL rows written are the first modeled daily quota to bind**. This calculation does not predict active duration; object duration must be measured under representative traffic before advertising concurrency or availability.

## Storage and lifecycle risks

The account-wide 5 GB and per-object 1 GB Free storage ceilings are hard boundaries. The current room schema keeps one serialized snapshot row per invite room and does not yet implement automatic room deletion/retention. Idle room rows therefore accumulate even after players leave. Before a public launch, add and test an explicit room-expiry policy that deletes room data after a documented retention window, and measure actual SQLite storage per room. Do not infer room capacity from snapshot size alone.

## Operational safeguards required before launch

- Surface a neutral "room service is at capacity; retry later" error when a quota-limited storage, request or duration operation fails.
- Do not silently switch plans or add paid products. Any paid-plan proposal requires separate owner approval.
- Track actual daily SQL writes, requests, duration and stored bytes before increasing admission limits.
- Keep hibernatable WebSockets; avoid in-memory timers and unawaited background work in the Durable Object.
- Add room expiry/deletion tests and verify behavior around daily quota reset.
- Keep the Colyseus implementation available as rollback until Cloudflare passes live integrated verification.

## Consequences

The design keeps the prototype within a no-paid-infrastructure constraint and makes the write quota the explicit early capacity guardrail. It also deliberately limits launch confidence: no account-level usage history or production load-test measurements are available, and persistent room cleanup plus some Durable Object lifecycle tests remain outstanding.