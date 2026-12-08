# Phase 9 — two-account production smoke checklist

This is a focused production smoke test for the deployed Phase 9 result pipeline. Use two distinct authenticated accounts on two Android devices, both running the same current APK. Record the APK build identifier, both account identifiers (non-secret internal IDs only), device models, Android versions, UTC test time and evidence links in the QA record. Do not record access tokens, HMAC values or other secrets.

## 1. Complete one full match

- [ ] Sign in as Account A on Device A and Account B on Device B.
- [ ] Create a private Ludo room on Device A; join it from Device B as the second seated player.
- [ ] Start and complete a full match until the authoritative server declares a winner.
- [ ] Confirm both clients receive the finished match state and result screen.

## 2. Confirm persistence exactly once

- [ ] Open Account A's profile/history and confirm the completed match appears exactly once.
- [ ] Open Account B's profile/history and confirm the same match appears exactly once.
- [ ] Confirm both rows refer to the same match ID / result, with the winner recorded as placement 1 and the other player as placement 2.
- [ ] Refresh/reopen both histories and confirm no duplicate result appears.
- [ ] Confirm each player's played count increments by one; only the winner's won count increments.
- [ ] Confirm win rate and current/best streaks update according to the finished-match result rules. Capture before/after values; streaks are based on finished matches, not abandoned matches.

## 3. Confirm friends leaderboard filtering

- [ ] Ensure Account A and Account B are accepted friends before the check.
- [ ] Confirm the leaderboard includes the accepted, unblocked friend and does not include unrelated accounts.
- [ ] In a separate controlled check, block one account from the other side and refresh the leaderboard; confirm that friend is excluded while the block exists.
- [ ] Unblock and refresh; confirm the accepted friend can appear again.

## 4. Confirm retry after a temporary Edge Function failure

- [ ] Perform this only in a controlled QA window or an isolated environment where a temporary Edge Function failure is safe. Do not disable or disrupt the production writer during normal play.
- [ ] Cause one result delivery attempt to receive a temporary non-success response (for example, a controlled HTTP 5xx), then restore the Edge Function.
- [ ] Confirm the Durable Object retains the result in its `result_outbox` while delivery fails and retries after backoff.
- [ ] Confirm the retry is accepted and the match appears exactly once in each participant's history; participant rows must not be duplicated.

## 5. Confirm a mismatched HMAC secret is detectable

- [ ] Run this check only in an isolated QA environment or a specifically approved maintenance window. Never paste or expose either secret in test evidence.
- [ ] Use two different valid test secrets (both at least 32 characters): one configured as the Worker `RESULTS_HMAC_SECRET`, the other as the Supabase `FRIENDLY_CLASH_RESULTS_HMAC_SECRET`.
- [ ] Trigger a result delivery attempt. The Edge Function should reject the signature with **HTTP 401** and JSON error **`The match result signature is invalid or expired.`**
- [ ] Confirm the Durable Object does not delete the pending outbox record; it increments `attempts`, schedules a retry, and stores `last_status = 401`.
- [ ] Restore matching secrets, allow a retry, and confirm the result is then persisted exactly once.

**Detection detail:** The current Edge Function returns the explicit 401 response above. The Durable Object records the response status in its internal result outbox as `last_status` (401) and increments the retry `attempts`. The current result-delivery code does not emit a dedicated application log line for an HMAC mismatch, so use the HTTP response and outbox status—not an assumed Worker log message—as the diagnostic evidence.

## Sign-off

- APK version/build:
- Account A / Device A / Android version:
- Account B / Device B / Android version:
- UTC date/time:
- Match ID:
- History exactly once for both accounts: Pass / Fail
- Stats and streaks: Pass / Fail
- Accepted/unblocked friends only: Pass / Fail
- Retry/idempotency: Pass / Fail
- HMAC mismatch detection: Pass / Fail
- Evidence / issues:
