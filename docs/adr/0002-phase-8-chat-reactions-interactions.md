# ADR 0002: Phase 8 chat, reactions and in-room interactions

- **Status:** Proposed — owner approval required before implementation
- **Date:** 2026-12-08
- **Scope:** Phase 8 only; one private Ludo room, ephemeral social events and the match screen
- **Decision basis:** Repository state read from `main` at `3fa25cbf9022a2e8285a26d3a28fe65324de1225`

## Context

The current transport is one SQLite-backed Durable Object per room. `apps/cloudflare/src/ludo-room.ts` accepts hibernatable WebSockets, restores each socket's serialized attachment after hibernation, parses `ClientMessage` intents from `packages/protocol`, and broadcasts typed `ServerMessage` events. It caps transport messages at 8 KiB and currently applies a 12-message/second per-socket transport guard. `packages/room-core` is pure state-transition code with injected time/randomness; `packages/protocol` strictly parses untrusted JSON.

The current `RoomSnapshot` persists as one JSON row in the DO SQLite table `room_state`. The current `user_blocks` table has RLS enabled and direct table privileges revoked from `authenticated`; the existing `get_friend_connections()` path is an authenticated SECURITY INVOKER wrapper over a private SECURITY DEFINER function. The match screen already has CHAT and REACT placeholders in its social bar; VOICE is a later phase and is not part of this ADR.

The accepted Phase 6 free-plan ADR (`docs/adr/0001-cloudflare-free-plan.md`) models approximately 320 SQLite row writes for a long match and uses a provisional 250-long-matches/day guardrail to retain 20% headroom. Phase 8 adds persisted social-policy state and therefore needs a revised estimate.

## Proposed decision

### 1. Transport and ephemeral lifecycle

1. Keep chat, reactions and interactions on the room's existing WebSocket. Clients submit typed intents only; the Durable Object validates permissions, rate limits and privacy before it accepts or broadcasts an event. No client decides recipient lists or authoritative social policy.
2. Store only the newest **50 chat messages** in the private DO room snapshot so a reconnecting participant can receive recent context. Each accepted chat append is committed to SQLite before it is broadcast. Replay the newest messages after authentication/reconnect, applying current block and session-mute filters for that recipient.
3. Do not persist reactions or interactions. Broadcast them as transient server-created events; do not store an event log, media, or social content in Supabase, Workers KV, analytics, or another service.
4. Define the social room's end as either (a) the match entering its terminal `finished` phase, or (b) an abandoned room in which every seated player's reconnect grace period has expired. At that point clear the chat buffer, block-list cache and social rate-limit state from the persisted room snapshot. A later rematch must start with an empty social buffer. This definition is necessary because the current DO implementation has no complete room-expiry/deletion lifecycle; it does not currently guarantee that a room row is deleted when all players leave. The Phase 8 implementation must add and test the social-data cleanup trigger without changing Ludo rules.
5. Keep the existing 8 KiB transport payload ceiling. A chat payload is additionally limited to 800 UTF-8 bytes, so ordinary chat cannot approach the transport limit.

**Alternative rejected:** keeping chat only in DO memory would lose it when the DO hibernates or is evicted. Writing social chat to Supabase would introduce persistent chat data, a second real-time path and additional privacy/retention obligations contrary to the requested ephemeral design. Cloudflare recommends its Hibernation WebSocket API for idle room connections; hibernation resets in-memory state, so the bounded chat history and reconnect-safe rate-limit state must be durable, while per-socket mute state belongs in serialized attachments.

### 2. Protocol and validation

Add typed client intents in `packages/protocol` for:

- `send_chat` with a text string;
- `send_reaction` with one allowlisted emoji;
- `send_interaction` with an interaction enum and a target player ID;
- `set_mute` with a target player ID and boolean state.

Add typed server events for the chat history/replay, a new chat message, a reaction and an interaction. Keep existing `room_error` responses; add explicit social rate-limit/validation error codes and a retry-after value where relevant.

Validation is performed at the protocol boundary and repeated as needed by room-core authorization:

- Trim chat text on the server; reject empty-after-trim text.
- Count Unicode code points (not UTF-16 code units) and allow at most **200 characters**.
- Encode the trimmed result as UTF-8 and allow at most **800 bytes**.
- Reject C0/C1 control characters (U+0000–U+001F and U+007F–U+009F).
- Reactions must be one exact string from the server-owned allowlist below. Do not accept arbitrary emoji or custom text as a reaction.
- Interaction type must be exactly one of `wave`, `nudge`, `cheer`, `taunt`. The target must be a different seated player in the same room. Clients cannot broadcast to arbitrary IDs or target spectators.

Proposed 24-emoji server allowlist:

`👍 ❤️ 😂 😮 😢 🔥 👏 🎉 🤔 😎 😡 🙏 💯 👀 🙌 😴 🥳 😭 🤝 💪 ⭐ 😜 🤦 💀`

### 3. Server-side rate limits

Implement the rate-limit decisions as pure, deterministic functions in `packages/room-core`, with caller-supplied time and explicit state. Persist the minimal rolling-window/cooldown state in the private room snapshot so a reconnect or DO hibernation cannot reset it. An accepted social event and its updated rate state are committed together once; no rate state is sent in public room/game views.

Initial limits proposed:

| Action | Limit | Scope |
|---|---:|---|
| Chat | 5 per 10 seconds | Per sender |
| Reaction | 10 per 10 seconds | Per sender |
| `wave`, `cheer`, `taunt` | 5 per 10 seconds | Combined per sender |
| `nudge` | 1 per 15 seconds | Per target player, room-wide |

Return a visible `room_error` (for example `RATE_LIMITED`) with retry timing when the caller exceeds a limit. Do not silently drop accepted-looking input. Keep the existing 12-message/second transport guard as a separate outer protection.

### 4. Block and mute privacy

**Block — account-level and enforced by the server**

- At every player or spectator join/rejoin, the Worker authenticates that account and reads **that account's own** block list through Supabase using that same user's access JWT and the project's publishable key. Never use, add, or expose a service-role key.
- Direct SELECT on `public.user_blocks` is currently revoked from `authenticated`. Add a narrowly scoped `public.get_my_block_list()` RPC: a private SECURITY DEFINER helper selects only rows with `blocker_id = auth.uid()`; an exposed SECURITY INVOKER wrapper calls it; lock down `search_path`; revoke EXECUTE from `PUBLIC` and `anon`; grant EXECUTE only to `authenticated`. It returns only blocked user UUIDs. It must not accept a caller-supplied owner/user ID.
- The Worker calls this RPC with the joining player's own JWT, then passes the resulting UUID list into the room through a Worker-only DO RPC/internal call. Do not accept a block-list supplied by the mobile client. Store the list in private DO state so it survives hibernation; never include it in `LobbyView`, game views or social events.
- Apply pairwise suppression in both directions: do not deliver A's chat, reaction or interaction to B when A's own list blocks B **or** B's own list blocks A. This matches the existing reciprocal privacy intent in friend discovery and prevents a blocked person from reaching the blocker through a different event type. Other recipients who are not blocked may still receive the event.
- If a block-list lookup fails, fail closed for social delivery to/from that connection until its own list loads; do not guess an empty list. Game play can continue.
- For an in-match block/unblock, use a typed, authenticated Worker privacy-action endpoint: it validates the caller's room membership, invokes the existing `block_user`/`unblock_user` RPC using that caller's JWT, reads the updated own block list using the same JWT, and updates the room through a Worker-only DO call. This makes a new block effective during the match rather than waiting for the next reconnect. The target must be a current room participant. No service-role credential is involved.

**Mute — per viewer session**

- `set_mute` is a typed WebSocket intent. It changes only that viewer's muted-sender set in that viewer's serialized socket attachment.
- Mute filters chat, reactions and interactions from that sender only for the muting viewer. It does not affect delivery to other players, authoritative game messages, account-level blocks or the other person's settings.
- The attachment survives DO hibernation. A new room session starts unmuted; no mute preference is written to Supabase or persisted as an account preference in this phase.

### 5. Spectator policy — owner approval requested

**Proposal:** spectators may read the current/replayed chat and receive social events; they may send reactions; they may not send chat or initiate `wave`, `nudge`, `cheer` or `taunt`. Spectators may mute a sender for their own session and use the same account-level block action. All spectator events remain subject to the same pairwise block filtering and rate limits.

This is intentionally more restrictive than player permissions and keeps spectators from interrupting gameplay while allowing lightweight presence. Please approve or change this before implementation.

### 6. Mobile experience

- Replace only the current CHAT and REACT placeholders in `LudoGameScreen`. Leave VOICE as a placeholder for Phase 10; do not add voice functionality in Phase 8.
- CHAT opens a Midnight & Gold bottom sheet, shows the most recent 50 messages, supports reconnect replay, has a 14sp minimum chat text size and an unread badge on the match social bar. Mark incoming messages read when the sheet is opened; keep unread count local to the current match session.
- REACT opens a five-emoji quick bar. Long-press opens the full 24-emoji tray. Reactions appear briefly above the board and fade; reduced-motion mode uses a small static toast instead of a floating animation.
- Long-press a player avatar to open the interaction menu (`wave`, `nudge`, `cheer`, `taunt`), plus Mute and Block.
- New/modified text is at least 11sp (chat at least 14sp); interactive targets are at least 48dp. Reuse the existing Midnight & Gold tokens, match-screen patterns, reduced-motion preference and haptic helpers. Use haptics only for meaningful user actions and respect the existing haptics setting.

### 7. Required tests before Phase 8 can be marked complete

- **Protocol:** trimmed/empty text; 200-code-point and 800-byte boundaries; over-limit Unicode; control characters; malformed objects; invalid emoji; invalid interaction enum/target fields.
- **Room-core:** chat/reaction/interaction rolling windows; nudge target cooldown; injected clock determinism; rate-limit errors/retry timing; symmetric block filtering; per-viewer mute filtering; spectator permissions; history bounded to 50; cleanup on terminal finish and abandoned-room expiry.
- **Durable Object integration:** two-way blocked delivery suppression; unblocked third-party fan-out; join-time own-block-list fetch; live block refresh; reconnect history ordering and 50-message cap; hibernation/rehydration of chat, rate buckets and socket mute attachments; social state cleared at room end; rate-limit errors delivered to sender.
- **Mobile:** unread badge increments/clears; chat open/close and send; reconnect history; five-item quick bar and full tray; avatar long-press; mute/block actions; 48dp targets and minimum font sizes; reduced-motion static-toast behavior; haptics setting respected.
- The owner runs the manual checklist in `docs/qa/phase-8.md` on real Android phones after implementation. Do not claim device verification before the owner reports it.

## Free-plan limits and capacity estimate

**Official documentation checked: 2026-12-08.** Values below are the published plan quotas, not a reading of current usage in the Friendly Clash Cloudflare or Supabase accounts. Usage from other projects/workers/objects shares the relevant account or organization allowance.

| Service / metered resource | Current Free allowance relevant to Phase 8 | Phase 8 impact |
|---|---:|---|
| Cloudflare Workers requests | 100,000/day; 10 ms CPU per request; 128 MB memory; 50 subrequests/request | Approximately 4 Worker `/connect` invocations per four-player room, plus room creation and any explicit privacy action. The join path's Auth/profile/block-list fetches are network waits; network wait does not consume Worker CPU. |
| Cloudflare Durable Object requests | 100,000/day; includes HTTP, WebSocket messages and alarms | 90 incoming social WebSocket messages are metered as 90/20 = **4.5 request-equivalents**. Add four connection-creation requests: approximately **8.5 DO request-equivalents** for this scenario and those four connections, excluding gameplay traffic, alarms and any additional joins/reconnects. |
| Cloudflare DO duration | 13,000 GB-seconds/day | Continue using the existing Hibernation WebSocket API; idle eligible objects do not accrue duration while hibernating. No concurrency guarantee is inferred from this quota. |
| Cloudflare DO SQLite | 5 million rows read/day; 100,000 rows written/day; 5 GB account-wide storage; 1 GB per SQLite-backed DO on Free | Existing single-row room snapshot model means each accepted chat/reaction event that commits rate state adds one row write. |
| Supabase Free | 5 GB egress/month; 500 MB database/project; 50,000 MAU; 2 million Realtime messages/month; 200 peak Realtime connections | Four own-block-list RPC reads per four-player room join, plus two own-JWT RPC operations for each in-match block/unblock action. Phase 8 social traffic does **not** use Supabase Realtime, so chat/reaction fan-out does not consume the Supabase Realtime message quota. |

### Four-player social traffic scenario

Assumptions supplied for this estimate: **30 chat messages total** and **60 reactions total** across one four-player match; each event is sent to all four connected participants unless pairwise block/mute filtering suppresses a recipient.

- Inbound client WebSocket messages: 30 + 60 = **90**.
- Maximum outbound event deliveries: 90 × 4 = **360** (120 chat deliveries + 240 reaction deliveries).
- Total message/event deliveries: 90 + 360 = **450 WebSocket frames**. This excludes sync/game-state/game-action traffic, errors, reconnect history replay and interaction events.
- DO request billing for social ingress: 90 ÷ 20 = **4.5 request-equivalents**; outbound WebSocket messages are not charged in the DO request dimension. Four initial socket creations add approximately four DO requests.
- SQLite: 30 chat appends + 60 persisted rate-state updates for accepted reactions + one terminal social-buffer cleanup = **91 additional row writes per match**. The reactions themselves are not retained; only the rolling rate state is persisted. Each chat message is at most 800 UTF-8 bytes, so the 50-message history cap bounds raw text to 40,000 bytes, plus small metadata.
- Using the prior ADR's high-side baseline of 320 writes for a long match, Phase 8 raises the modeled total to approximately **411 row writes per long four-player match**. To preserve at least 20% daily headroom against the 100,000-row-write allowance, revise the provisional guardrail from 250 to **190 long four-player matches/day**: 190 × 411 = **78,090 modeled writes/day**, leaving approximately 21.9% before other account usage. Other rooms, game actions, alarms, reconnects and projects consume the same quota, so the real allowance may be lower. Interaction volume was not specified and is not included in the 91-write scenario; every accepted interaction that updates persisted rate state adds another row write.
- The 90-message scenario uses only 4.5 of the 100,000 daily DO request-equivalents (plus four socket handshakes), so the modeled SQL-write budget is the first quota dimension likely to constrain this scenario. This is a planning model, not a measured workload or a guarantee of capacity.

### Free-plan failure behavior and safeguards

- Cloudflare states that, on Workers Free, further operations of a resource type fail with an error after that free limit is exceeded; daily DO limits reset at 00:00 UTC. Do not assume automatic overage, burst capacity or a paid upgrade.
- Catch storage/quota failures and return a clear room-service capacity error. No paid plan, billing, add-on or other paid third party is authorized.
- Keep the 8 KiB transport limit and the stricter 800-byte chat limit. Cloudflare's DO WebSocket receive limit is much larger (32 MiB); the application limit remains intentionally lower.
- Record actual Cloudflare DO requests, duration, SQLite rows read/written and storage before increasing the 190-match planning guardrail. Current account consumption and actual match-duration measurements are unavailable in this ADR, so available headroom cannot be guaranteed.
- No new libraries or paid services are proposed for Phase 8.

## Official sources checked 2026-12-08

- Cloudflare, [Durable Objects pricing](https://developers.cloudflare.com/durable-objects/platform/pricing/) — Free DO request/duration and SQLite read/write/storage quotas; 20:1 incoming WebSocket metering; outbound WebSocket messages uncharged; hibernation duration behavior. Page reports last updated 2026-08-10.
- Cloudflare, [Durable Objects limits](https://developers.cloudflare.com/durable-objects/platform/limits/) — Free 100 classes/account, 5 GB total SQLite-backed DO storage/account, 1 GB per DO on Free, 32 MiB received WebSocket message size. Page reports last updated 2026-06-01.
- Cloudflare, [Workers limits](https://developers.cloudflare.com/workers/platform/limits/) — Workers Free requests, CPU, memory and subrequest limits. Page reports last updated 2026-07-28.
- Cloudflare, [Use WebSockets](https://developers.cloudflare.com/durable-objects/best-practices/websockets/) — Hibernation WebSocket API, client connection continuity while the DO is out of memory, and serialized attachments for restoration. Page reports last updated 2026-06-19.
- Supabase, [About billing on Supabase](https://supabase.com/docs/guides/platform/billing-on-supabase) — Free egress, database, MAU, Realtime messages and peak-connection quotas.
- Supabase, [Row Level Security](https://supabase.com/docs/guides/database/postgres/row-level-security) — use `auth.uid()` to scope data/functions to the requesting user and restrict privileges for authenticated access.

## Owner approval requested

Please approve or amend these decisions before implementation:

1. Spectators may read chat and react, but may not send chat or player-targeted interactions.
2. Block suppression is symmetric if either participant has blocked the other; in-match block/unblock is performed through a Worker route using only the caller's JWT.
3. Mute is per room socket session; it survives DO hibernation but resets for a new connection.
4. The proposed room-end triggers are terminal match finish or full abandonment after all reconnect grace periods expire.
5. The 190 long-four-player-matches/day provisional guardrail is an estimate pending real account usage; it is not a service-level promise.

**No Phase 8 implementation, code change, QA checklist, merge, deployment or completion tag is authorized by this ADR alone.**
