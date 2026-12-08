# Phase 9 — results, stats and history Android QA

Run this checklist on at least two physical Android devices using distinct authenticated accounts. Use at least three accounts for privacy and friends-leaderboard checks. Record actual devices and Android versions; do not mark device verification complete until the owner records the results.

## Production backend deployment record

Verified on 2026-12-08 UTC:

- [x] Supabase migration `phase9_match_results` applied (database migration version `20261208205418`).
- [x] Supabase Edge Function `record-match-result` deployed and active (version 1; HMAC-authenticated endpoint, JWT verification disabled by design).
- [x] Cloudflare Worker `friendly-clash-room-server` deployed (version 6; source commit `e9e49199238fb7b82acd8ac47c5235184eb765fd`).
- [x] Cloudflare Worker secret binding `RESULTS_HMAC_SECRET` is present. The owner configured the matching Supabase secret `FRIENDLY_CLASH_RESULTS_HMAC_SECRET`.
- [x] Cloudflare deploy workflow passed typecheck, all 29 Worker tests, deployment dry run and production deployment ([workflow run](https://github.com/uKg-gta/Friendly-Clash/actions/runs/48159544836)).
- [ ] End-to-end signed-result delivery from a real completed match through the deployed Worker, Edge Function and database is verified. Keep this open until a physical-device match is completed and its result is confirmed saved exactly once.

## Match result recording
- [ ] Complete a normal two-player Ludo match; confirm the server result is saved exactly once.
- [ ] Confirm the winner has placement 1 and won=true; the other seated player has placement 2 and won=false.
- [ ] Repeat the same result submission through the test harness; confirm it is idempotent and does not add another match or participant row.
- [ ] Disconnect all seated players from a started match until reconnect grace expires; confirm it is recorded as abandoned with no winner, no placements and no win increment.
- [ ] Leave an empty lobby before starting; confirm it is not counted as a played match.
- [ ] Restore a pre-Phase-9 active room snapshot; confirm the match is recorded with an unknown start timestamp rather than dropped or assigned a fabricated start time.
- [ ] Simulate a temporary Edge Function failure; confirm the Durable Object retains the result outbox item and retries after backoff, including after room-state deletion/eviction.

## Profile stats and history
- [ ] Confirm played includes started finished and abandoned matches.
- [ ] Confirm won and win-rate count finished results only; abandoned matches do not award wins or break streak calculations.
- [ ] Check current streak is the leading run of wins in newest finished matches; best streak is the longest run.
- [ ] Open match history and verify game, date, status, placement and stats.
- [ ] Load another history page and verify no duplicates or gaps; confirm stable ordering for equal timestamps.

## Friends leaderboard and privacy
- [ ] Create accepted friendships among three accounts and verify only accepted friends appear.
- [ ] Block one friend in either direction; confirm that friend disappears from the leaderboard after refresh.
- [ ] Unblock and verify the friend may appear again after refresh.
- [ ] Sign in as a different account and confirm the first user's private history and stats are not readable.
- [ ] Attempt direct client INSERT, UPDATE and DELETE against both result tables; all must be denied.
- [ ] Attempt to invoke the privileged writer RPC using an authenticated client; it must be denied.
- [ ] Submit an invalid HMAC, altered body, stale timestamp and mismatched request ID to the Edge Function; all must be rejected.
- [ ] Submit a valid signed payload with a winner outside the participant list; the database must reject it.

## Accessibility and regression
- [ ] All new text is at least 11sp, controls have at least 48dp touch targets and remain readable with larger font settings.
- [ ] Verify Midnight & Gold styling is consistent with existing Profile and Friends patterns.
- [ ] Verify Phase 8 chat, reactions, mute and block behavior remains unchanged.
- [ ] Verify Ludo gameplay, reconnect, timeout and spectator flows remain unchanged.

## Owner verification record
- APK versionCode:
- APK build identifier:
- Device A / Android version:
- Device B / Android version:
- Device C / Android version (if used):
- Date tested:
- Result: Pass / Fail
- Issues filed:
