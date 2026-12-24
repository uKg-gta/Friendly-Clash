import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyPlayerAction,
  applyRoomAlarm,
  buildMatchResultPayload,
  connectPlayer,
  createRoomSnapshot,
  getLobbyView,
  getPlayerPublicView,
  getSpectatorPublicView,
  isConversationCardsGameState,
  setPlayerReady,
  setRoomOptions,
  startMatch,
} from '../dist/index.js';

const fixedRng = () => 0.42;
const host = { userId: 'u-host', username: 'host', displayName: 'Host' };
const guest = { userId: 'u-guest', username: 'guest', displayName: 'Guest' };

test('Conversation Cards room defaults: 2P, timer 0, spectators off, group_discussion, deep_talks', () => {
  let snap = createRoomSnapshot({
    roomCode: 'conv000001',
    matchId: '11111111-1111-4111-8111-111111111111',
    host,
    gameId: 'conversation_cards',
  });

  const lobby = getLobbyView(snap);
  assert.equal(lobby.gameId, 'conversation_cards');
  assert.equal(lobby.maxPlayers, 2);
  assert.equal(lobby.turnTimerSeconds, 0);
  assert.equal(lobby.ruleset, 'group_discussion');
  assert.equal(lobby.allowSpectators, false);
  assert.equal(lobby.packId, 'deep_talks');
  assert.equal(lobby.intensity, 'all');

  snap = connectPlayer(snap, host, 1000, false);
  snap = setRoomOptions(snap, host.userId, 6, 60, {
    ruleset: 'round_robin',
    allowSpectators: true,
    packId: 'midnight_talks',
    intensity: 'deep',
  });
  assert.equal(snap.maxPlayers, 6);
  assert.equal(snap.turnTimerSeconds, 0, 'Conversation Cards always keeps turn timer disabled');
  assert.equal(snap.ruleset, 'round_robin');
  assert.equal(snap.allowSpectators, true);
  assert.equal(snap.packId, 'midnight_talks');
  assert.equal(snap.intensity, 'deep');

  assert.throws(() => setRoomOptions(snap, host.userId, 2, 0, { ruleset: 'classic' }), {
    code: 'INVALID_ROOM_OPTIONS',
  });
});

test('Conversation Cards lifecycle: start, answers, ready-check advance, no timeout auto-skip, end session', () => {
  let snap = createRoomSnapshot({
    roomCode: 'conv000002',
    matchId: '22222222-2222-4222-8222-222222222222',
    host,
    gameId: 'conversation_cards',
    maxPlayers: 4,
    ruleset: 'group_discussion',
    packId: 'friendship',
    intensity: 'medium',
  });

  snap = connectPlayer(snap, host, 1000, false);
  snap = connectPlayer(snap, guest, 1000, false);
  snap = setPlayerReady(snap, host.userId, true);
  snap = setPlayerReady(snap, guest.userId, true);
  snap = startMatch(snap, host.userId, 2000, fixedRng);

  assert.equal(snap.phase, 'playing');
  assert.equal(snap.turnDeadlineAt, null);
  assert.equal(isConversationCardsGameState(snap.gameState), true);

  const p1View = getPlayerPublicView(snap, host.userId);
  const p2View = getPlayerPublicView(snap, guest.userId);
  assert.equal(p1View?.gameId, 'conversation_cards');
  assert.equal(p1View?.currentCard?.id, p2View?.currentCard?.id);
  assert.equal(p1View?.blindReveal, true);

  const specView = getSpectatorPublicView(snap, 'u-spec');
  assert.equal(specView?.gameId, 'conversation_cards');
  assert.equal(specView?.viewerId, null);

  // Guest submits answer (hidden from host until host answers), then both ready up to advance
  const firstId = p1View.currentCard.id;
  const ans = applyPlayerAction(
    snap,
    guest.userId,
    { type: 'submit_answer', text: 'Definitely mountains', expectedCardId: firstId },
    2500,
    fixedRng,
  );
  snap = ans.snapshot;
  assert.equal(ans.events[0]?.type, 'answer_submitted');

  const ready1 = applyPlayerAction(snap, guest.userId, { type: 'next_card', expectedCardId: firstId }, 3000, fixedRng);
  snap = ready1.snapshot;
  assert.equal(ready1.events[0]?.type, 'next_ready_updated');

  const adv = applyPlayerAction(snap, host.userId, { type: 'next_card', expectedCardId: firstId }, 3200, fixedRng);
  snap = adv.snapshot;
  assert.equal(adv.events[0]?.type, 'card_advanced');
  assert.equal(snap.turnDeadlineAt, null);

  // Alarm fires -> never auto-skips or finishes Conversation Cards
  const alarm = applyRoomAlarm(snap, 999_999, fixedRng);
  assert.equal(alarm.events.length, 0);
  assert.equal(alarm.snapshot.phase, 'playing');

  // Host ends session -> buildMatchResultPayload returns null (excluded from leaderboards)
  const ended = applyPlayerAction(snap, host.userId, { type: 'end_session' }, 5000, fixedRng);
  assert.equal(ended.snapshot.phase, 'finished');
  assert.equal(buildMatchResultPayload(ended.snapshot, 'finished', 5000, 'host_ended'), null);
  assert.equal(buildMatchResultPayload(ended.snapshot, 'abandoned', 5000, 'all_players_expired'), null);
});
