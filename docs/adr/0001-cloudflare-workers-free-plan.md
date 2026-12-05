# ADR 0001: Cloudflare Durable Objects on the Workers Free plan

- **Status:** Accepted for prototype and constrained private beta only
- **Date:** 2026-12-05
- **Scope:** Phase 6 authoritative room service; no paid Cloudflare plan or paid service is authorized

## Context

Friendly Clash needs an authoritative, low-concurrency room service for private Ludo matches. The implementation uses one SQLite-backed Durable Object per invite room, hibernatable WebSockets, persisted room snapshots and alarms. The original Colyseus service remains the rollback implementation.

Free-plan ceilings are hard limits. Cloudflare states that when a Free allowance is exceeded, further operations of that type fail; they do not silently convert to paid usage. No account upgrade, paid resource or spending authorization is included in this decision.

## Official limits reviewed on 2026-12-05

| Dimension | Workers Free allowance / limit | Design consequence |
|---|---:|---|
| DO storage backend | SQLite only | Use SQLite-backed DOs; no KV-backed DO namespace |
| DO requests | 100,000/day | Includes HTTP requests, RPC sessions, WebSocket messages and alarm invocations |
| DO duration | 13,000 GB-s/day | Hibernation is required; idle hibernatable sockets should not keep an object active |
| SQL rows read | 5,000,000/day | Avoid repeated full-table reads; restore the single-row snapshot |
| SQL rows written | 100,000/day | Persist state transitions, not UI frames or heartbeat ticks |
| SQLite stored data | 5 GB/account total | Bound room retention and clean up abandoned rooms |
| DO classes | 100/account | One Ludo class is within the limit |
| DO CPU | 30 seconds active CPU per invocation by default | Keep handlers bounded; no long synchronous loops |
| Received WebSocket message | 32 MiB platform maximum | Keep the application cap at 8 KiB |
| Worker requests | 100,000/day | Room creation and authenticated connection entrypoints also use Worker requests |
| Worker CPU | 10 ms per incoming HTTP request | Keep Worker routing/authentication entrypoints light; DO CPU accounting is separate |

Daily Free allowances reset at 00:00 UTC. Hibernatable WebSockets do not incur DO duration while the object is idle and eligible to hibernate. Incoming WebSocket messages and alarm invocations still count as DO requests.

Sources:
- [Durable Objects pricing](https://developers.cloudflare.com/durable-objects/platform/pricing/)
- [Durable Objects limits](https://developers.cloudflare.com/durable-objects/platform/limits/)
- [Workers limits](https://developers.cloudflare.com/workers/platform/limits/)

## Decision

1. Keep the Worker and SQLite-backed Durable Objects on Workers Free.
2. Use one Durable Object per invite room and hibernatable WebSockets.
3. Keep the Ludo room cap at four players. Ten sockets are a transport stress test, not ten seats.
4. Persist only authoritative state transitions and lifecycle deadlines; never persist per-frame UI state.
5. Keep the 8 KiB application message cap and 12 messages/second per-socket guard as abuse ceilings, not throughput targets.
6. Treat limit exhaustion as service unavailable. Return a retry-later error where possible; do not tight-loop retry, silently drop authoritative writes, or enable paid billing.
7. Keep Colyseus as rollback/reference until Cloudflare passes lifecycle and live Android verification.

## Capacity estimate and assumptions

This is a planning model, not production telemetry. Budget one conservative four-player match as follows:

| Work per match | Assumption | DO requests |
|---|---:|---:|
| Room creation | 1 initialization | 1 |
| Four WebSocket connections | 4 authenticated connect requests | 4 |
| Player intents | 80 total ready/start/roll/move/sync/leave/retry messages | 80 |
| Turn and reconnect alarms | 12 alarm invocations | 12 |
| **Total** | **One four-player match** | **97** |

At 97 requests/match, 100,000 DO requests/day gives a theoretical ceiling of about **1,030 matches/day**. Applying a 50% reserve for retries, reconnects, malformed messages and traffic variance gives a planning ceiling of **about 515 matches/day**. This is a request-budget estimate, not a concurrency guarantee.

For duration, assume 2 GB-s/match (for example, 16 seconds aggregate active time at 128 MiB). The 13,000 GB-s/day allowance would then support 6,500 matches/day, so request volume is the modeled bottleneck. Replace this assumption with measured Cloudflare analytics before expanding the beta.

Assume 30 persisted snapshot writes/match: about 30,900 writes/day at the theoretical request ceiling or 15,450/day at the reserve-adjusted ceiling, below 100,000 writes/day. Reads are assumed below 5 million/day because each DO restores one snapshot row and then works in memory. The 5 GB account storage limit cannot safely be converted into match count until snapshot size, room retention and cleanup are measured.

## Ten-socket stress interpretation

The test opens ten simultaneous transport sessions against one test room and verifies deterministic admission/rejection, no state corruption, no private-view leakage and bounded per-socket rate limiting. No more than four distinct players may be admitted; excess sessions must receive a structured rejection.

## Go/no-go conditions

The Free plan is acceptable for a small private beta only if tests confirm four-player authoritative play, ten-socket admission control, reconnect within 120 seconds and rejection after expiry, timer/alarm recovery, snapshot restoration without privacy leaks, and message/rate limits. If measured usage or required behavior exceeds Free allowances, stop new room creation and reassess before any paid-plan discussion. No automatic upgrade is permitted.
