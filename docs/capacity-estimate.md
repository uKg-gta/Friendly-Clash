# Phase 6 free-plan capacity estimate

**Snapshot date:** 2026-12-05  
**Status:** Planning estimate; not production telemetry

See [ADR 0001](adr/0001-cloudflare-workers-free-plan.md) for the plan decision and official limits.

## Per-match request model

A conservative four-player match is budgeted at 97 Durable Object requests:

- 1 room initialization
- 4 authenticated WebSocket connect requests
- 80 total client messages (ready, start, roll/move, sync, leave and retries)
- 12 turn/reconnect alarm invocations

The 100,000 DO requests/day Free allowance therefore yields about 1,030 theoretical matches/day. A 50% reserve yields a planning ceiling of about 515 matches/day. This is not a concurrent-room guarantee.

## CPU and duration model

At 2 GB-s/match, the 13,000 GB-s/day duration allowance yields 6,500 matches/day. Requests are the modeled bottleneck. Hibernatable sockets reduce idle duration, but inbound messages and alarms still count.

## SQL model

At 30 persisted transitions/match, the theoretical request ceiling uses about 30,900 row writes/day; the reserve-adjusted ceiling uses about 15,450/day, below the 100,000/day Free write allowance. SQL reads are assumed below 5 million/day because each object restores one snapshot row and then operates in memory.

## Storage and guardrails

The account has 5 GB total SQLite-backed Durable Object storage on Free. Storage cannot be converted into match count until serialized snapshot size, retention and cleanup are measured. Add a room TTL/cleanup policy before public launch. Keep four players per Ludo room, inbound messages at 8 KiB maximum and per-socket rate at 12 messages/second.

The ten-socket stress test verifies admission and isolation, not a ten-player game. Capture requests, duration, SQL rows read/written, stored bytes, alarm count, reconnect frequency and rejected connections before beta expansion. Recalculate using observed P50/P95 match traffic and retain at least 50% headroom.
