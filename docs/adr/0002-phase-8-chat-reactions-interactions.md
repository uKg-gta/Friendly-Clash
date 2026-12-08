# ADR 0002: Phase 8 chat, reactions and in-room interactions

- **Status:** Accepted — owner approved the six decisions in chat on 2026-12-08
- **Date:** 2026-12-08
- **Scope:** Phase 8 only; one private Ludo room, ephemeral social events and the match screen
- **Decision basis:** Repository state inspected on 2026-12-08; see source observations below

## Implementation record

The accepted design is being implemented in PR #30. Worker block-list reads carry a request-start timestamp, and Durable Object privacy updates use a monotonic pending revision so an older in-flight join or mutation response cannot overwrite a newer block/unblock state. The branch contains the shared social protocol and room-core rules, the caller-scoped block-list RPC migration, Worker/DO chat and privacy handling, mobile chat/reaction/player-action controls, and the owner Android QA checklist at `docs/qa/phase-8.md`. This record describes implementation scope, not a completion claim: green CI, database migration verification, owner-run physical-device QA and the separate merge gate remain required.

A read-only check of the connected Friendly Clash Supabase project on 2026-12-08 confirmed that only the Phase 4/5 migrations are applied; the Phase 8 migration remains pending and was **not** applied to the live database. The existing `public.user_blocks` table denies direct SELECT/INSERT to both `anon` and `authenticated`, and the `private` schema is usable by `authenticated` but not `anon`. The Supabase security advisor also reported a pre-existing exposed `public.rls_auto_enable()` SECURITY DEFINER function callable by `anon` and `authenticated`; that unrelated baseline issue is not changed in Phase 8.

## Context and verified current behavior

The current transport is one SQLite-backed Durable Object per room. `apps/cloudflare/src/ludo-room.ts` accepts hibernatable WebSockets, restores serialized socket attachments, parses typed `ClientMessage` values and broadcasts typed server messages. The transport caps payloads at 8 KiB and currently applies a 12-message/second per-socket guard. The current `RoomSnapshot` is stored as one JSON row in the DO SQLite table `room_state`.

The existing lifecycle is **not** a complete room-expiry/cleanup implementation:

- `disconnectPlayer()` marks a player disconnected and records a reconnect deadline.
- `leavePlayer()` removes a player immediately in the lobby, but marks a playing player disconnected with a reconnect deadline.
- `applyRoomAlarm()` removes lobby players whose reconnect deadlines have expired. In a match it deliberately retains expired `offlineUntil` entries as tombstones so late reconnects are rejected.
- When a turn deadline expires, `applyRoomAlarm()` auto-plays the current player's turn. That transition can finish the match.
- `getNextAlarmAt()` returns the earliest deadline strictly later than now, or `null`. `scheduleNextAlarm()` deletes the alarm when it receives `null`.
- There is no existing deletion of the `room_state` row when the last lobby player leaves, when all playing players' reconnect windows expire, or when a match finishes. The Phase 6 ADR 0001 explicitly records that automatic room deletion/retention is not implemented and that idle room rows accumulate.
- A newly created, connected lobby has no turn or offline deadline, so `getNextAlarmAt()` normally returns `null`; that is not itself evidence the room is abandoned.

The Worker currently authenticates a supplied Supabase access token by calling Supabase Auth `/auth/v1/user`, then reads the caller's profile using the same bearer token and the publishable key (`apps/cloudflare/src/auth.ts`). The public Worker route `/api/rooms/:code/connect` overwrites the internal `X-FC-Identity` header with the identity returned by that authentication step, removes the external Authorization header, and forwards the request to the room stub. `apps/cloudflare/cloudflare.config.ts` exports `LudoRoom` as a Durable Object class; `apps/cloudflare/src/index.ts` obtains its stub from the Worker execution context's `exports`. The intended trust boundary is therefore the Worker-to-DO binding, not a client-accessible DO endpoint. The DO currently validates the shape of `X-FC-Identity`, not a Supabase JWT itself; its trust in that identity depends on the Worker remaining the only ingress and overwriting the header on every connection request.

The existing `public.user_blocks` table has RLS enabled and all direct table privileges revoked from `anon` and `authenticated`. The migration `supabase/migrations/20261204051632_phase5_friends_and_presence.sql` **does contain** `public.block_user(uuid)` and `public.unblock_user(uuid)`:

- Each public wrapper is `SECURITY INVOKER`, has an empty `search_path`, revokes execution from `PUBLIC` and `anon`, and grants execution to `authenticated`.
- Each calls a private `SECURITY DEFINER` helper with an empty `search_path`; the helpers derive the actor from `auth.uid()`, reject unauthenticated/self/invalid targets as applicable, and mutate only the caller's block relationship. Blocking also removes the friendship row. The follow-up Phase 5 migration `20261204052421_phase5_restrict_private_rpc_execute.sql` revokes public/anon access to the private schema, grants schema USAGE to `authenticated`, and grants the required helper EXECUTE privileges to `authenticated`.
- These are existing authenticated-user RPCs, not Worker/service-role RPCs. They are usable from the Worker only when the request carries the affected user's own JWT and the project's publishable key.
- There is **no** dedicated `get_my_block_list()` RPC in the current migrations. Direct table reads are revoked, so the dedicated read RPC described below is a proposed Phase 8 migration dependency, not existing functionality.

The accepted Phase 6 free-plan ADR (`docs/adr/0001-cloudflare-free-plan.md`) estimates approximately 320 SQLite row writes for a long match and uses a provisional 250-long-matches/day guardrail. Phase 8 adds persisted social state and requires a revised, still-provisional workload estimate.

## Proposed decision

### 1. Transport, room lifecycle and ephemeral cleanup

Keep chat, reactions and interactions on the room's existing WebSocket. Clients send typed intents only; the Durable Object validates membership, permissions, rate limits and privacy before accepting or delivering an event. No client supplies recipient lists or authoritative privacy state.

Store only the newest **50 chat messages** in the private DO room snapshot for reconnect replay. Commit an accepted chat append before broadcasting it. Reactions and interactions are transient: do not retain their event history or write them to Supabase, Workers KV, analytics or another service. Their rate-limit state is retained only while the social room is active.

#### Proposed room lifecycle state machine

The room lifecycle is a separate concern from the existing Ludo game phase. The following states and transitions are proposed; they do not exist in the current implementation.

| Lifecycle state | Trigger | Required action |
|---|---|---|
| `LOBBY_ACTIVE` | Room created; at least one seated player remains | Social features may be used subject to permissions. No idle-online timeout is proposed in this phase. |
| `MATCH_ACTIVE` | Host starts a valid match | Continue social features and bounded chat history. |
| `MATCH_FINISHED` | A player action transitions game state to terminal `finished` | First publish the authoritative terminal game events/state and disabled turn timer; then immediately clear all ephemeral social state in the same DO event turn. |
| `MATCH_FINISHED` (timeout path) | A turn alarm calls `applyRoomAlarm()`; timeout auto-play transitions game state to `finished` | Publish the timeout/game events and terminal game state; then perform the same immediate social cleanup before returning from `alarm()`. Do not expect another alarm: the finished snapshot has no turn deadline and `getNextAlarmAt()` can return `null`. |
| `ABANDONED` (lobby) | Last seated player explicitly leaves, or the alarm removes the last disconnected lobby player after their reconnect deadline | Immediately clear social state, close any remaining sockets, delete the `room_state` row and set the in-memory snapshot to `null`. A later request sees the room as unavailable. |
| `ABANDONED` (match) | Every seated player is disconnected and every seated player's reconnect deadline is at or before the current alarm time | The alarm that observes the final expired deadline performs cleanup immediately; do not leave expired tombstones waiting for a later alarm. Clear social state, close remaining sockets (including spectators), delete the `room_state` row and set the in-memory snapshot to `null`. A late reconnect is rejected. |
| `SOCIAL_CLEANED` | Cleanup completed after `MATCH_FINISHED` | Chat, block-list cache, social rate buckets and per-socket mute sets are erased. Preserve the finished game snapshot for the current result screen/room participants; social sends and deliveries are disabled for the rest of that room's lifetime. |

**Normal finish and timeout finish:** cleanup is part of the same synchronous Durable Object lifecycle handler that commits/publishes the terminal game transition. It is not scheduled as a later alarm or background task. This avoids a window where the game is terminal but chat remains deliverable.

**All players disconnect:** the existing close handler schedules reconnect deadlines. The alarm that reaches the latest seated player's deadline must evaluate the complete set of seated players after applying due deadlines. In a playing room, the existing room-core code keeps expired deadlines as tombstones; the Phase 8 proposal adds an explicit all-seated-players-expired check in the DO lifecycle adapter and cleans the abandoned room in that same alarm invocation. If a timeout and the final reconnect deadline are due together, process the existing deterministic room alarm transition, then evaluate abandonment; do not leave the room waiting for a non-existent next alarm.

**Lobby abandoned before start:** explicit `leave_room` already removes a lobby player. The Phase 8 proposal checks the resulting player list immediately; if it is empty, clean and delete the room row in that same leave handler. If the last lobby player disconnects without an explicit leave, the reconnect alarm removes that player; if that leaves no seated players, clean and delete the room row in that same alarm invocation. A connected but idle lobby is not considered abandoned by this proposal because it has no deadline; adding a lobby idle-expiry policy is outside scope and remains an owner decision if desired.

**When `getNextAlarmAt()` returns `null`:** never rely on a future alarm to notice that there is no future alarm. Every event that can make the room terminal or abandoned must run the lifecycle check and cleanup **before** calling `scheduleNextAlarm()`: player action after a normal finish, `alarm()` after timeout/offline-deadline processing, and explicit lobby leave. The DO constructor's restore path must also reconcile a persisted terminal/abandoned lifecycle marker before scheduling; this makes recovery safe if the object is evicted between a snapshot commit and cleanup. If a still-active connected lobby has no deadline, `null` correctly means no alarm is needed.

**What is deleted and when:**

- At terminal match finish: immediately delete the chat history, cached block lists/privacy-verification state, persisted social rate buckets and every connected socket's mute set. Reactions/interactions have no stored history; any currently displayed transient reaction is allowed to expire client-side and no new social event is delivered.
- At lobby abandonment or all-player match abandonment: perform the same social deletion and additionally delete the entire `room_state` row, close any remaining sockets and make the room unavailable.
- At a terminal match finish, preserve the non-social finished game snapshot for the result screen; this ADR does not introduce a general TTL/deletion policy for finished room/game records. ADR 0001's broader storage-retention concern remains.
- No chat, reaction, interaction, block-list cache or mute preference is written to Supabase.

**Idempotence and crash safety:** add an explicit persisted lifecycle marker (or equivalent atomic state transition) and commit the terminal marker in the same snapshot write that records the terminal game state, before publishing terminal events. Social sends/deliveries are disabled as soon as that marker is committed. Cleanup then clears all social fields and commits the cleaned marker once. If the DO is evicted between the terminal commit and the cleanup commit, the constructor restore path sees the terminal marker and completes cleanup before accepting sockets. Repeated cleanup calls become no-ops. Abandoned-room cleanup first commits an `ABANDONED` lifecycle marker, then deletes `room_state` with an idempotent `DELETE ... WHERE id = 1`, sets the in-memory snapshot to `null`, and closes sockets; if eviction occurs between the marker and delete, restore sees `ABANDONED` and completes deletion before accepting sockets. A repeat sees no snapshot and does nothing. During constructor recovery, if the room row is absent but hibernated WebSockets are restored, close those orphaned sockets instead of leaving them attached to a nonexistent room. Cleanup must be synchronous/awaited in the same DO event handler, never detached as unawaited background work.

**Alternative rejected:** keeping chat only in DO memory would lose it when the DO hibernates or is evicted. Persisting chat in Supabase would add permanent chat data, a second real-time path and additional privacy/retention obligations. Cloudflare's WebSocket Hibernation API requires reconnect-safe state to live in storage or serialized attachments, not ordinary in-memory fields.

### 2. Protocol and validation

Add typed client intents in `packages/protocol` for:

- `send_chat` with a text string;
- `send_reaction` with one allowlisted emoji;
- `send_interaction` with an interaction enum and target player ID;
- `set_mute` with a target player ID and boolean state.

Add typed server events for chat history/replay, a new chat message, a reaction and an interaction. Keep `room_error`; add explicit social rate-limit/validation errors and retry timing where relevant.

Validation is performed at the protocol boundary and repeated as needed by room-core authorization:

- Trim chat text on the server; reject empty-after-trim text.
- Count Unicode code points (not UTF-16 code units), maximum **200 characters**.
- Encode the trimmed result as UTF-8, maximum **800 bytes**.
- Reject C0/C1 control characters (U+0000–U+001F and U+007F–U+009F).
- Reactions must be one exact string from the server-owned allowlist below.
- Interaction type must be exactly one of `wave`, `nudge`, `cheer`, `taunt`. Target must be a different seated player in the same room. Spectators cannot be interaction targets.

Proposed 24-emoji server allowlist:

`👍 ❤️ 😂 😮 😢 🔥 👏 🎉 🤔 😎 😡 🙏 💯 👀 🙌 😴 🥳 😭 🤝 💪 ⭐ 😜 🤦 💀`

### 3. Server-side rate limits

Implement rate-limit decisions as pure, deterministic functions in `packages/room-core`, with caller-supplied time and explicit state. Persist minimal rolling-window/cooldown state in the private room snapshot so reconnect or DO hibernation cannot reset it. Commit an accepted social event and its updated rate state together; never expose rate state in public room/game views.

Initial limits proposed:

| Action | Limit | Scope |
|---|---:|---|
| Chat | 5 per 10 seconds | Per sender |
| Reaction | 10 per 10 seconds | Per sender |
| `wave`, `cheer`, `taunt` | 5 per 10 seconds | Combined per sender |
| `nudge` | 1 per 15 seconds | Per target player, room-wide |

Return a visible `room_error` (for example `RATE_LIMITED`) with retry timing when exceeded. Do not silently drop accepted-looking input. Keep the existing 12-message/second transport guard as separate outer protection.

### 4. Block-list authentication, trust boundary and reciprocal filtering

**Verified existing authentication/trust boundary**

1. The mobile client sends its Supabase access token as the bearer token to the public Worker route. `authenticateSupabaseToken()` validates it by calling Supabase Auth `/auth/v1/user` with the project's publishable key and that exact bearer token. It then reads the profile with the same bearer token. The user ID comes from the Auth response, not a client-supplied ID.
2. The Worker obtains the room stub through its configured Durable Object export/binding. It overwrites `X-FC-Identity` with the authenticated profile identity and strips Authorization before forwarding the WebSocket upgrade. A client-provided `X-FC-Identity` is therefore overwritten on this route.
3. The DO currently checks the shape of that identity header, then attaches its user ID to the accepted socket. It does not currently retrieve block lists or independently validate JWTs. Phase 8 should retain the Worker-only binding trust boundary but avoid adding any new client-supplied identity/privacy headers; the Worker must overwrite the existing identity header on the supported route.

**Required trust-boundary safeguards for Phase 8**

- Keep the Durable Object namespace private to the trusted Worker binding/export. Do not add a public route, public namespace binding, or alternate worker that forwards arbitrary identity headers to `LudoRoom.fetch()`.
- The public Worker route must always authenticate the bearer JWT first, remove/overwrite any incoming internal identity header, and derive the room identity only from Supabase Auth.
- Do not accept block lists from client-controlled HTTP headers, query parameters, WebSocket messages or client intents. For the initial join, the Worker may pass the verified list in an internal header on the **same** WebSocket-upgrade request it already forwards to the DO; before forwarding, it must explicitly delete any incoming `X-FC-Identity` and `X-FC-Block-List` values and set both from the authenticated identity and own-JWT RPC result. The DO validates the list and binds it to the Worker-authenticated identity. These are Worker-generated transport fields, not client-forgeable identity headers: the public Worker route overwrites them and the DO namespace remains private to that Worker binding. Use Worker-to-DO RPC methods through the binding for live block/unblock updates; do not expose those methods through the public HTTP API.
- The DO RPC method must validate the caller/user UUID and the block-list payload shape (array of unique UUIDs, bounded to a reasonable maximum), bind the list to the same authenticated user ID that the Worker passes for that connection, and reject malformed/oversized data. This validates structure and association; provenance is guaranteed by the private Worker binding, not by trusting the RPC argument alone.
- Do not expose the internal RPC through the public Worker HTTP API. Never accept client-forgeable internal identity headers. No Supabase service-role key is used.

**Join/rejoin block-list data flow (proposed)**

1. Worker validates the caller's JWT as above and retains the same bearer token for the rest of the request.
2. Worker calls the proposed `public.get_my_block_list()` RPC at `/rest/v1/rpc/get_my_block_list` using the project's publishable key plus **that same caller's JWT**. It does not use a service-role key or substitute another user's token.
3. This RPC is a **new migration dependency**: it does not currently exist. Add a private SECURITY DEFINER helper with `search_path = ''` that selects only `public.user_blocks.blocked_id` rows where `blocker_id = auth.uid()`; expose a SECURITY INVOKER wrapper with no user-ID argument; revoke EXECUTE from `PUBLIC` and `anon`; grant EXECUTE only to `authenticated`. Return only blocked UUIDs. Direct table SELECT remains revoked.
4. If the RPC returns valid data, Worker adds the verified list as a Worker-generated internal header to the same DO WebSocket-upgrade request, after deleting any incoming value for that header. The DO validates shape, size, uniqueness and user-ID association against the Worker-generated identity, then stores it only in private DO state and binds it to the new socket. If the list is unavailable, Worker sets an explicit unverified marker; the DO must not treat a missing header as an empty block list. This reuses the existing DO connection request rather than adding a separate DO RPC/request for every join. Never expose lists in `LobbyView`, game state, chat payloads or errors.
5. The DO treats a list as verified only after this Worker RPC succeeds. It uses each recipient's own list and each sender's own list for pairwise filtering: suppress delivery from A to B if A blocks B **or** B blocks A. Apply the same check to chat, history replay, reactions and interactions. A third participant not involved in the block relationship may still receive the event.
6. If initial block-list retrieval fails, malformed data is returned, or the Worker-to-DO privacy RPC fails, the socket may remain connected for game play but is marked privacy-unverified. Do not deliver social content to that connection, and do not deliver its social content to anyone else, until a successful verified refresh. Fail closed; never substitute an empty list.

**Existing block/unblock RPC semantics and in-match updates**

- `public.block_user(uuid)` and `public.unblock_user(uuid)` **already exist** in the Phase 5 migration. Both are SECURITY INVOKER wrappers with an empty `search_path`, EXECUTE revoked from `PUBLIC`/`anon`, and EXECUTE granted to `authenticated`. Their private SECURITY DEFINER helpers also use an empty `search_path` and derive the actor from `auth.uid()`. Blocking inserts only the caller's `(blocker_id, blocked_id)` relationship and removes the friendship row; unblocking deletes only the caller's relationship. These functions are supported dependencies, subject to the user's own JWT and normal authenticated role.
- A dedicated `get_my_block_list()` read RPC is **not** present and must be added in a future Phase 8 migration. Do not claim it already exists.
- For an in-match block/unblock, the Worker exposes a proposed authenticated privacy-action route. It validates the caller JWT, then calls a Worker-only DO RPC to confirm that the caller and target are both current room participants and to place the caller's social delivery in a privacy-pending (fail-closed) state. The Worker invokes the existing `block_user`/`unblock_user` RPC using the caller's own JWT and publishable key, then calls `get_my_block_list()` with that same JWT and sends the verified result to the DO through its Worker-only RPC. The DO rechecks current room membership when applying the update, binds the list to the caller, and re-enables social delivery only after successful validation.
- Both caller and target must be seated players or active spectators in that room at authorization time; self-targets are rejected. If the target leaves between the pre-check and update, the DO's final membership check rejects the live update; the account-level Supabase change may already have succeeded, so the caller's session remains privacy-pending until a fresh list is fetched and applied. The Worker should report that partial outcome clearly and retry only the read/update, not repeat the block mutation blindly.
- If the block/unblock RPC succeeds but list refresh fails, keep the affected caller privacy-pending and fail closed for its social send/receive path until a later successful refresh. If the mutation itself fails, do not change the cached list; refresh it before restoring the session to verified state. Other participants' delivery decisions continue to require both sides' lists to be verified.
- A block/unblock action applies to all connected sessions for that account in the room, not only the socket that initiated it. Update each matching attachment/session's verification state and cached block data atomically within the DO event handler.

### 5. Player and spectator permission matrix

All permissions below are enforced in the Durable Object after authenticated role/membership is established. Hiding a control in the mobile UI is not an authorization check.

| Capability | Seated player | Spectator | Server enforcement |
|---|---|---|---|
| Read live chat | Yes | Yes | Deliver only after pairwise block and viewer-mute filtering |
| Receive chat history/replay (last 50) | Yes | Yes | Replay through the same recipient-specific filters; no bypass on reconnect |
| Receive reactions | Yes | Yes | Apply block/mute filters |
| Send reactions | Yes | Yes | Validate room membership, allowlist and per-sender rate limit |
| Send chat messages | Yes | **No** | Reject spectator `send_chat` with an explicit permission error |
| Initiate player-targeted interactions | Yes, to another seated player | **No** | Reject spectator intent; sender and target must be distinct seated players |
| Mute users | Yes | Yes | Per-viewer socket attachment; applies only to that viewer |
| Block users | Yes | Yes | Account-level block via authenticated Worker route; target must be a current room participant |

Spectators have **read-only chat** but may **send reactions**. They cannot send chat or initiate `wave`, `nudge`, `cheer` or `taunt`. They may mute and block using the same privacy model as players. Server-side checks must reject disallowed intents even if a modified client sends them directly.

### 6. Mute — per viewer session

`set_mute` changes only the muting viewer's muted-sender set in that viewer's serialized socket attachment. It filters chat, reactions and interactions from that sender for that viewer only. It does not affect other recipients, authoritative game messages, account-level blocks or the sender's settings. The attachment survives DO hibernation; a new room session starts unmuted. No mute preference is stored in Supabase or persisted as an account preference in this phase. Spectators have the same per-session mute capability.

### 7. Mobile experience

- Replace only the current CHAT and REACT placeholders in `LudoGameScreen`. Leave VOICE as a placeholder for Phase 10; do not add voice functionality in Phase 8.
- CHAT opens a Midnight & Gold bottom sheet, shows the most recent 50 messages, supports reconnect replay, has a 14sp minimum chat text size and an unread badge on the match social bar. Mark incoming messages read when the sheet is opened; keep unread count local to the current match session.
- REACT opens a five-emoji quick bar. Long-press opens the full 24-emoji tray. Reactions appear briefly above the board and fade; reduced-motion mode uses a small static toast instead of a floating animation.
- Long-press a player avatar to open the interaction menu (`wave`, `nudge`, `cheer`, `taunt`), plus Mute and Block.
- New/modified text is at least 11sp (chat at least 14sp); interactive targets are at least 48dp. Reuse the existing Midnight & Gold tokens, match-screen patterns, reduced-motion preference and haptic helpers. Use haptics only for meaningful user actions and respect the existing haptics setting.

### 8. Required tests before Phase 8 can be marked complete

- **Protocol:** trimmed/empty text; 200-code-point and 800-byte boundaries; over-limit Unicode; control characters; malformed objects; invalid emoji; invalid interaction enum/target fields.
- **Room-core:** chat/reaction/interaction rolling windows; nudge target cooldown; injected clock determinism; rate-limit errors/retry timing; symmetric block filtering; per-viewer mute filtering; player/spectator permission matrix; history bounded to 50; lifecycle cleanup on normal finish, timeout finish, final lobby leave, final lobby reconnect expiry, all-player match reconnect expiry, repeated cleanup and restore reconciliation.
- **Durable Object integration:** two-way blocked delivery suppression; unblocked third-party fan-out; own-JWT block-list lookup; verified Worker-to-DO RPC; malformed/untrusted privacy payload rejection; live block/unblock refresh across all sessions; fail-closed lookup/mutation failure; reconnect history ordering and 50-message cap; hibernation/rehydration of chat, rate buckets and mute attachments; cleanup on all lifecycle transitions; no dependence on a subsequent alarm after `getNextAlarmAt()` becomes null; rate-limit/permission errors delivered to sender.
- **Mobile:** unread badge increments/clears; chat open/close and send; reconnect history; five-item quick bar and full tray; avatar long-press; mute/block actions; 48dp targets and minimum font sizes; reduced-motion static-toast behavior; haptics setting respected.
- The owner runs the manual checklist in `docs/qa/phase-8.md` on real Android phones after implementation. Do not claim device verification before the owner reports it.

## Free-plan limits and capacity estimate

**Official documentation checked: 2026-12-08.** Values below are published plan quotas, not a reading of current usage in Friendly Clash's Cloudflare or Supabase accounts. Usage from other projects/workers/objects shares the relevant account or organization allowance.

| Service / metered resource | Current Free allowance relevant to Phase 8 | Phase 8 impact |
|---|---:|---|
| Cloudflare Workers requests | 100,000/day; 10 ms CPU per request; 128 MB memory; 50 subrequests/request | Approximately four Worker `/connect` invocations per four-player room, plus room creation and explicit privacy actions. Auth/profile/block-list calls are network requests; network wait does not consume Worker CPU. |
| Cloudflare Durable Object requests | 100,000/day; includes HTTP, WebSocket messages and alarms | Incoming WebSocket messages are metered at one request per 20 messages. |
| Cloudflare DO duration | 13,000 GB-seconds/day | Continue using the existing Hibernation WebSocket API; idle eligible objects do not accrue duration while hibernating. This quota is not a concurrency guarantee. |
| Cloudflare DO SQLite | 5 million rows read/day; 100,000 rows written/day; 5 GB account-wide storage; 1 GB per SQLite-backed DO on Free | Each accepted social event that updates the single persisted room snapshot causes one modeled row write. Each alarm scheduling write is already included in the Phase 6 baseline, not added again in the social-event calculation. |
| Supabase Free | 5 GB egress/month; 500 MB database/project; 50,000 MAU; 2 million Realtime messages/month; 200 peak Realtime connections | Four own-block-list RPC reads per four-player room join, plus block/unblock mutation and refresh calls. Phase 8 chat/reaction fan-out uses the DO WebSocket, not Supabase Realtime. |

### Four-player social traffic scenario

Assumptions: **30 chat messages total** and **60 reactions total** in one four-player match; all four are connected; each inbound social event is delivered to all four participants unless pairwise block/mute filtering suppresses a recipient. These are frames, not unique users or API requests.

- **90 inbound social frames:** 30 chat + 60 reactions.
- **360 outbound social frames:** 90 events × 4 recipients (120 chat + 240 reaction deliveries).
- **450 total WebSocket frames:** 90 inbound + 360 outbound. This excludes gameplay/sync traffic, errors, reconnect history replay and interaction events.
- **4.5 Durable Object request-equivalents** for incoming social frames: 90 ÷ 20. Outgoing frames are not charged in the DO request dimension.
- Four connection creations add approximately four DO requests, for approximately **8.5 DO request-equivalents** total in this illustrative social-plus-initial-connections scenario. This excludes room creation, reconnects, alarms and gameplay requests; it is not a whole-match request estimate. It also excludes in-match block/unblock Worker-to-DO RPC calls: Cloudflare counts each separate Durable Object stub RPC method call as one additional DO request, so those privacy actions add request usage beyond 8.5. The mobile player-action sheet also performs a participant-scoped block-status lookup before showing the current Block/Unblock state; each lookup adds one Worker request, one DO stub RPC request and one caller-JWT `get_my_block_list()` RPC. This optional lookup is not included in the illustrative 8.5 request-equivalents.

**91 additional SQLite row writes — assumptions and exclusions:**

- 30 accepted chat appends, each committed with its chat rate-state update in the same room-snapshot write.
- 60 accepted reactions, each committing its persisted rolling rate-state update in one room-snapshot write; reaction events themselves are not retained.
- One terminal social-state cleanup commit.
- Total: 30 + 60 + 1 = **91 additional writes per match** over the Phase 6 baseline.
- This estimate assumes each of the 30 chat messages and 60 reactions is accepted and the stated rate-state persistence strategy is used. It does not add another write for a chat rate bucket separately from its chat append.
- The 91-write estimate **excludes all interaction traffic** (wave, nudge, cheer, taunt), mute changes, block/unblock updates, block-list refreshes, reconnect replay, error messages, and any extra writes needed by a final implementation. Each additional accepted interaction that commits rate state is an additional snapshot write. It also excludes the existing baseline game's alarm and state writes, which remain in the Phase 6 estimate. Block-status lookups do not write DO SQLite rows; they do add Worker/DO RPC and Supabase read usage as noted above.

Using the Phase 6 high-side baseline of approximately 320 writes for a long match, the combined modeled total is **approximately 411 row writes per long four-player match** (320 + 91). At 100,000 SQLite rows written/day, 190 × 411 = **78,090 modeled writes/day**, approximately 21.9% below the published quota before any other account usage. Therefore **190 long four-player matches/day is only a provisional planning guardrail**, not verified capacity, an admission limit, concurrency promise or service-level objective. It must not be used as an operational admission threshold until actual account-level DO writes, requests, duration, storage and non-game workload have been measured. Shared account usage and excluded social actions can reduce the available headroom substantially.

The 90 inbound social frames account for 4.5 request-equivalents, and four initial socket creations bring the illustrative total to approximately 8.5. The 91 SQL-write calculation is separate from that request calculation. These numbers do not establish which quota binds first under actual production traffic.

### Free-plan failure behavior and safeguards

- The Phase 6 ADR records Cloudflare Free quota exhaustion as an operation error until daily reset; do not assume overage, burst capacity or automatic upgrade.
- Catch storage/quota failures and return a clear room-service capacity error. No paid plan, billing, add-on or paid third party is authorized.
- Keep the 8 KiB transport limit and stricter 800-byte chat limit.
- Record actual Cloudflare DO requests, duration, SQLite rows read/written and stored bytes before making any capacity or admission claim. Current account consumption and actual match-duration measurements are unavailable.
- No new libraries or paid services are proposed for Phase 8.

## Official sources and repository evidence checked 2026-12-08

Repository files inspected on the Phase 8 branch/current `main` base:

- `apps/cloudflare/src/ludo-room.ts` — socket authentication handoff, hibernation attachment restoration, close/leave/alarm lifecycle, `applyRoomAlarm()`, `getNextAlarmAt()`, and alarm deletion when next deadline is null.
- `packages/room-core/src/room.ts` — `disconnectPlayer()`, `leavePlayer()`, lobby expiry, playing reconnect tombstones, timeout auto-play and next-alarm calculation.
- `apps/cloudflare/src/index.ts`, `apps/cloudflare/src/auth.ts`, `apps/cloudflare/cloudflare.config.ts` — Supabase JWT validation, Worker routing, internal identity header overwrite and DO export/binding.
- `supabase/migrations/20261204051632_phase5_friends_and_presence.sql` — `user_blocks`, table privileges, existing `block_user`/`unblock_user` helpers and authenticated wrappers.
- `docs/adr/0001-cloudflare-free-plan.md` — existing quota assumptions and explicit lack of room-row expiry/deletion.

Official plan/API sources checked 2026-12-08:

- Cloudflare, [Durable Objects pricing](https://developers.cloudflare.com/durable-objects/platform/pricing/) — Free DO request/duration and SQLite read/write/storage quotas; each stub RPC method call counts as a request; 20:1 incoming WebSocket metering; outbound WebSocket messages uncharged; hibernation duration behavior.
- Cloudflare, [Durable Objects limits](https://developers.cloudflare.com/durable-objects/platform/limits/) — Free class/storage limits and WebSocket message ceiling.
- Cloudflare, [Workers limits](https://developers.cloudflare.com/workers/platform/limits/) — Workers Free requests, CPU, memory and subrequest limits.
- Cloudflare, [Use WebSockets](https://developers.cloudflare.com/durable-objects/best-practices/websockets/) — Hibernation WebSocket API and serialized attachments.
- Supabase, [About billing on Supabase](https://supabase.com/docs/guides/platform/billing-on-supabase) — Free egress, database, MAU and Realtime quotas.
- Supabase, [Row Level Security](https://supabase.com/docs/guides/database/postgres/row-level-security) — `auth.uid()` scoping and privilege restriction for authenticated requests.

## Owner approval requested

Please approve or amend these decisions before implementation:

1. Spectators may read live/replayed chat and receive reactions; they may send reactions, but not chat or player-targeted interactions. Both players and spectators may mute and block.
2. Block suppression is symmetric if either participant has blocked the other. A dedicated `get_my_block_list()` RPC is a new proposed migration dependency; existing `block_user`/`unblock_user` RPCs are verified in the Phase 5 migration.
3. Block-list retrieval uses the caller's own JWT and publishable key; Worker-to-DO RPC is trusted only through the private Worker binding. Unverified privacy state fails closed.
4. Mute is per room socket session; it survives DO hibernation but resets for a new connection.
5. Terminal normal/timeout finish immediately clears social state while preserving the finished game snapshot. Empty lobby and all-player reconnect-expired abandonment delete the room snapshot. Connected-but-idle lobby expiry is not included.
6. The 91-write social estimate excludes interactions and other omitted operations. The 190 long-four-player-matches/day guardrail remains provisional and is not a verified admission limit.

**Owner approval:** The owner explicitly approved all six decisions above in chat on 2026-12-08. Phase 8 implementation is authorized within this ADR's scope and delivery guardrails. Approval does not waive tests, green CI, free-plan limits, the owner-run Android QA gate, or the separate merge/completion requirements.
