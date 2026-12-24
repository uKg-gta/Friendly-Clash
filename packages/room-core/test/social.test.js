import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ALLOWED_REACTIONS,
  ALLOWED_STICKERS,
  SOCIAL_CHAT_HISTORY_LIMIT,
  createSocialState,
  isSocialDeliveryAllowed,
  recordChatMessage,
  recordInteraction,
  recordReaction,
  recordSticker,
  setSocialPrivacy,
} from '../dist/index.js';

const uid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

test('chat trims text, validates Unicode and UTF-8 size, and retains only 50', () => {
  let state = createSocialState();
  const first = recordChatMessage(state, { senderId: uid(1), senderName: 'A', text: '  hello  ', now: 1 });
  assert.equal(first.message.text, 'hello');
  state = first.state;
  assert.throws(() => recordChatMessage(state, { senderId: uid(1), senderName: 'A', text: 'x'.repeat(201), now: 2 }), {
    code: 'CHAT_TOO_LONG',
  });
  assert.throws(() => recordChatMessage(state, { senderId: uid(1), senderName: 'A', text: '💛'.repeat(201), now: 3 }), {
    code: 'CHAT_TOO_LONG',
  });
  assert.throws(() => recordChatMessage(state, { senderId: uid(1), senderName: 'A', text: 'bad\u0001text', now: 4 }), {
    code: 'INVALID_CHAT',
  });
  for (let i = 0; i < 51; i++)
    state = recordChatMessage(state, { senderId: uid(1), senderName: 'A', text: 'x', now: 20_000 + i * 2_000 }).state;
  assert.equal(state.chatHistory.length, SOCIAL_CHAT_HISTORY_LIMIT);
  assert.equal(state.chatHistory[0].id, 3);
});

test('chat accepts the exact 200-code-point and 800-byte Unicode boundary', () => {
  const accepted = recordChatMessage(createSocialState(), {
    senderId: uid(1),
    senderName: 'A',
    text: '😀'.repeat(200),
    now: 1,
  });
  assert.equal(Array.from(accepted.message.text).length, 200);
  assert.throws(
    () =>
      recordChatMessage(createSocialState(), {
        senderId: uid(1),
        senderName: 'A',
        text: '😀'.repeat(201),
        now: 1,
      }),
    { code: 'CHAT_TOO_LONG' },
  );
});

test('chat rate-limits each sender to five messages per rolling ten seconds', () => {
  let state = createSocialState();
  for (let i = 0; i < 5; i++)
    state = recordChatMessage(state, { senderId: uid(1), senderName: 'A', text: 'hello', now: i * 1_000 }).state;
  assert.throws(() => recordChatMessage(state, { senderId: uid(1), senderName: 'A', text: 'sixth', now: 5_000 }), {
    code: 'RATE_LIMITED',
    retryAfterMs: 5_000,
  });
});

test('reactions are allowlisted and limited to ten per sender per ten seconds', () => {
  let state = createSocialState();
  assert.equal(ALLOWED_REACTIONS.length, 24);
  assert.throws(() => recordReaction(state, { senderId: uid(1), emoji: '🤖', now: 0 }), { code: 'INVALID_REACTION' });
  for (let i = 0; i < 10; i++) state = recordReaction(state, { senderId: uid(1), emoji: '👏', now: i });
  assert.throws(() => recordReaction(state, { senderId: uid(1), emoji: '👏', now: 10 }), { code: 'RATE_LIMITED' });
});

test('stickers are allowlisted and share the ten-per-ten-seconds reaction rate limit', () => {
  let state = createSocialState();
  assert.equal(ALLOWED_STICKERS.length, 8);
  assert.throws(() => recordSticker(state, { senderId: uid(1), stickerId: 'unknown', now: 0 }), {
    code: 'INVALID_STICKER',
  });
  for (let i = 0; i < 10; i++) state = recordSticker(state, { senderId: uid(1), stickerId: 'oh_nice', now: i });
  assert.throws(() => recordSticker(state, { senderId: uid(1), stickerId: 'gg_respect', now: 10 }), {
    code: 'RATE_LIMITED',
  });
});

test('interaction sender limits and room-wide nudge target cooldown are deterministic', () => {
  let state = createSocialState();
  for (let i = 0; i < 5; i++)
    state = recordInteraction(state, { senderId: uid(1), targetPlayerId: uid(2), interaction: 'wave', now: i });
  assert.throws(
    () => recordInteraction(state, { senderId: uid(1), targetPlayerId: uid(2), interaction: 'cheer', now: 6 }),
    { code: 'RATE_LIMITED' },
  );
  state = recordInteraction(state, { senderId: uid(2), targetPlayerId: uid(1), interaction: 'nudge', now: 20_000 });
  assert.throws(
    () => recordInteraction(state, { senderId: uid(3), targetPlayerId: uid(1), interaction: 'nudge', now: 21_000 }),
    { code: 'RATE_LIMITED' },
  );
});

test('stale join block lists cannot overwrite a newer privacy update or clear pending verification', () => {
  let state = createSocialState();
  state = setSocialPrivacy(state, uid(1), true, [uid(2)], 200);
  state = setSocialPrivacy(state, uid(1), true, [], 100);
  assert.deepEqual(state.privacyByUser[uid(1)].blockedUserIds, [uid(2)]);

  state = setSocialPrivacy(state, uid(1), false, [], 300, true);
  state = setSocialPrivacy(state, uid(1), true, [], 350);
  assert.equal(state.privacyByUser[uid(1)].verified, false);
  assert.equal(state.privacyByUser[uid(1)].pending, true);

  state = setSocialPrivacy(state, uid(1), true, [uid(2)], 400, false, true);
  assert.equal(state.privacyByUser[uid(1)].verified, true);
  assert.equal(state.privacyByUser[uid(1)].pending, false);
  assert.deepEqual(state.privacyByUser[uid(1)].blockedUserIds, [uid(2)]);
});

test('blocking is symmetric, per-viewer mute applies only to the viewer, and unverified privacy fails closed', () => {
  let state = createSocialState();
  state = setSocialPrivacy(state, uid(1), true, [uid(2)], 100);
  state = setSocialPrivacy(state, uid(2), true, [], 101);
  state = setSocialPrivacy(state, uid(3), true, [], 102);
  assert.equal(isSocialDeliveryAllowed(state, uid(1), uid(2)), false);
  assert.equal(isSocialDeliveryAllowed(state, uid(2), uid(1)), false);
  assert.equal(isSocialDeliveryAllowed(state, uid(1), uid(3)), true);
  assert.equal(isSocialDeliveryAllowed(state, uid(1), uid(3), [uid(1)]), false);
  state = setSocialPrivacy(state, uid(3), false, [], 103);
  assert.equal(isSocialDeliveryAllowed(state, uid(1), uid(3)), false);
  assert.equal(isSocialDeliveryAllowed(state, uid(3), uid(3)), false);
});
test('chat rejects bidirectional overrides, isolates, and zero-width formatting characters', () => {
  for (const text of [
    'safe\u202Etxt',
    'safe\u202Atxt',
    'safe\u2066txt',
    'safe\u200Btxt',
    'safe\u200Ctxt',
    'safe\u2060txt',
    'safe\uFEFFtxt',
  ]) {
    assert.throws(
      () =>
        recordChatMessage(createSocialState(), {
          senderId: uid(1),
          senderName: 'A',
          text,
          now: 1,
        }),
      { code: 'INVALID_CHAT' },
    );
  }
});

test('chat allows compound ZWJ and variation-selector emojis from mobile keyboards', () => {
  const sample = 'Nice roll 🤦\u200D♂️ ❤️\u200D🔥 👨‍👩‍👧 👍🏽';
  const result = recordChatMessage(createSocialState(), {
    senderId: uid(1),
    senderName: 'A',
    text: sample,
    now: 1,
  });
  assert.equal(result.message.text, sample);
});
