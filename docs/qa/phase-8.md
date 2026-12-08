# Phase 8 — Android QA checklist

Run this checklist on at least two physical Android devices after the Phase 8 APK is built. Use separate authenticated accounts. Do not mark device verification complete until the owner records the tested APK version, device models, Android versions and results.

## Setup
- [ ] Install the same Phase 8 APK on two devices and sign in with two distinct accounts.
- [ ] Create a private Ludo room on device A and join as a seated player on device B.
- [ ] Join from a third account as a spectator if available.
- [ ] Confirm all clients remain connected while gameplay continues.

## Chat
- [ ] Player A opens CHAT, sends a message and sees it exactly once.
- [ ] Player B and the spectator receive the message.
- [ ] Spectator can read chat but has no chat composer and cannot send chat using a modified client.
- [ ] Close and reopen CHAT; the latest 50 messages appear in order.
- [ ] Disconnect/reconnect a client and verify history is replayed without duplicates.
- [ ] Verify empty, whitespace-only, control-character, over-200-code-point and over-800-byte messages are rejected with a visible error.
- [ ] Send more than the permitted rolling-window rate and verify a rate-limit error with retry timing.

## Reactions and interactions
- [ ] Open REACT and send each quick reaction.
- [ ] Long-press REACT and verify all 24 allowlisted reactions are available.
- [ ] Spectator can send reactions; other participants receive them.
- [ ] Spectator cannot initiate player-targeted interactions.
- [ ] Long-press another seated player's avatar and send wave, nudge, cheer and taunt.
- [ ] Confirm a targeted interaction is delivered only to its intended target, not every room participant.
- [ ] Confirm the intended target sees a short interaction toast above the board with sender and interaction.
- [ ] Verify interaction and nudge cooldown errors are shown clearly.

## Mute and block privacy
- [ ] Mute a participant and confirm only the muting viewer stops receiving that sender's chat, reactions and interactions.
- [ ] Unmute and verify delivery resumes.
- [ ] Block a participant and confirm chat/history/reactions/interactions are suppressed in both directions.
- [ ] Confirm a third participant who is not part of the block relationship can still receive allowed social events.
- [ ] Unblock and verify delivery resumes after the server refreshes the caller's block list.
- [ ] Simulate block-list lookup/refresh failure; social delivery for the affected account must fail closed while gameplay remains usable.
- [ ] Confirm the block action is saved through the caller's own authenticated account and applies across that account's active room sessions.

## Lifecycle and resilience
- [ ] Hibernation/rehydration preserves chat history, rate-limit windows and per-socket mute settings.
- [ ] A normal match finish immediately closes social features and clears chat/rate/privacy state while preserving the result screen.
- [ ] A timeout-driven finish performs the same cleanup.
- [ ] The last explicit lobby player leaving deletes the room snapshot and closes remaining sockets.
- [ ] A lobby whose final disconnected player expires is abandoned and cleaned during that alarm.
- [ ] A match whose every player has exceeded reconnect grace is abandoned and cleaned during that alarm.
- [ ] Restore a room with a persisted terminal/abandoned marker and verify cleanup is idempotent.
- [ ] Verify cleanup does not depend on a future alarm when the next alarm deadline is null.

## Accessibility and regression
- [ ] Chat text is at least 14sp; all newly added labels are at least 11sp.
- [ ] Interactive controls are at least 48dp and have accessible labels.
- [ ] Chat unread badge increments for incoming messages and clears when CHAT is opened.
- [ ] Reaction toast floats/fades normally and remains static when Android Reduce Motion is enabled.
- [ ] Permission/rate-limit errors appear as a visible match-screen toast and clear automatically. Rate-limit feedback includes the retry delay.
- [ ] Chat, reaction and player-action controls close or hide immediately when the match finishes.
- [ ] Existing gameplay, 2D fallback, 3D renderer diagnostics, reconnect, sound and haptics continue working.
- [ ] Verify voice remains a placeholder; Phase 8 does not enable voice functionality.

## Owner verification record

- APK versionCode:
- APK build identifier:
- Device A / Android version:
- Device B / Android version:
- Date tested:
- Result: Pass / Fail
- Issues filed:
