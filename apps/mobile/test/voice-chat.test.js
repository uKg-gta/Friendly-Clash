import test from 'node:test';
import assert from 'node:assert/strict';
import { createVoiceChatController } from '../src/lib/voice-chat-controller.js';

function createFakeTransportHarness() {
  const events = [];
  let callbacks = null;
  let micEnabled = false;
  const mutedParticipants = new Map();

  const createTransport = (cb) => {
    callbacks = cb;
    return {
      async connect(url, token) {
        events.push({ type: 'connect', url, token });
      },
      async disconnect() {
        events.push({ type: 'disconnect' });
      },
      async setMicrophoneEnabled(enabled) {
        micEnabled = enabled;
        events.push({ type: 'mic', enabled });
      },
      setParticipantMuted(userId, muted) {
        mutedParticipants.set(userId, muted);
      },
    };
  };

  return {
    createTransport,
    events,
    getMicEnabled: () => micEnabled,
    getMutedParticipants: () => mutedParticipants,
    triggerSpeakers: (ids) => callbacks?.onActiveSpeakersChanged(ids),
    triggerReconnecting: () => callbacks?.onReconnecting(),
    triggerReconnected: () => callbacks?.onReconnected(),
    triggerDisconnected: (reason) => callbacks?.onDisconnected(reason),
  };
}

const SAMPLE_TOKEN = {
  url: 'wss://friendly-clash.livekit.test',
  token: 'signed.jwt.token',
  roomName: 'fc-room-abcde12345',
  identity: 'user-1',
  displayName: 'Player 1',
  role: 'player',
  canPublish: true,
  expiresAt: '2026-12-10T16:00:00.000Z',
};

test('permission-denied flow blocks token fetch and preserves text-chat fallback message', async () => {
  let tokenFetched = false;
  const controller = createVoiceChatController({
    fetchToken: async () => {
      tokenFetched = true;
      return SAMPLE_TOKEN;
    },
    requestMicPermission: async () => false,
    createTransport: () => null,
  });

  await controller.join();
  const state = controller.getState();
  assert.equal(state.status, 'permission_denied');
  assert.equal(tokenFetched, false);
  assert.match(state.statusMessage ?? '', /text chat/i);
});

test('push-to-talk keeps mic muted until held, and open-mic respects mute toggle', async () => {
  const harness = createFakeTransportHarness();
  const controller = createVoiceChatController({
    fetchToken: async () => SAMPLE_TOKEN,
    requestMicPermission: async () => true,
    createTransport: harness.createTransport,
  });

  await controller.join();
  assert.equal(controller.getState().status, 'connected');
  assert.equal(controller.getState().mode, 'push_to_talk');
  assert.equal(harness.getMicEnabled(), false);

  await controller.setPushToTalkActive(true);
  assert.equal(harness.getMicEnabled(), true);

  await controller.setPushToTalkActive(false);
  assert.equal(harness.getMicEnabled(), false);

  await controller.setMode('open_mic');
  assert.equal(harness.getMicEnabled(), true);

  await controller.toggleMute();
  assert.equal(controller.getState().muted, true);
  assert.equal(harness.getMicEnabled(), false);

  await controller.leave();
  assert.equal(controller.getState().status, 'idle');
});

test('spectators join listen-only without requesting microphone permission', async () => {
  let micRequested = false;
  const harness = createFakeTransportHarness();
  const controller = createVoiceChatController({
    spectator: true,
    fetchToken: async () => ({ ...SAMPLE_TOKEN, role: 'spectator', canPublish: false }),
    requestMicPermission: async () => {
      micRequested = true;
      return true;
    },
    createTransport: harness.createTransport,
  });

  await controller.join();
  assert.equal(micRequested, false);
  assert.equal(controller.getState().status, 'connected');
  assert.equal(controller.getState().canPublish, false);
  assert.equal(harness.getMicEnabled(), false);

  await controller.setMode('open_mic');
  assert.equal(harness.getMicEnabled(), false);
});

test('speaking indicators filter locally muted participants and handle reconnect flows', async () => {
  const harness = createFakeTransportHarness();
  const timers = [];
  let tokenCount = 0;

  const controller = createVoiceChatController({
    fetchToken: async () => {
      tokenCount += 1;
      return { ...SAMPLE_TOKEN, token: `jwt-${tokenCount}` };
    },
    requestMicPermission: async () => true,
    createTransport: harness.createTransport,
    scheduleTimer: (fn) => {
      timers.push(fn);
      return timers.length;
    },
    clearTimer: () => {},
  });

  await controller.join();
  harness.triggerSpeakers(['user-2', 'user-3']);
  assert.deepEqual(controller.getState().speakingUserIds, ['user-2', 'user-3']);

  controller.toggleLocalMuteParticipant('user-2');
  assert.deepEqual(controller.getState().speakingUserIds, ['user-3']);
  assert.equal(harness.getMutedParticipants().get('user-2'), true);

  // In-band transport reconnecting -> reconnected
  harness.triggerReconnecting();
  assert.equal(controller.getState().status, 'reconnecting');
  harness.triggerReconnected();
  assert.equal(controller.getState().status, 'connected');

  // Full disconnect -> scheduled reconnect fetches fresh token
  harness.triggerDisconnected('network drop');
  assert.equal(controller.getState().status, 'reconnecting');
  assert.equal(controller.getState().reconnectAttempts, 1);
  assert.equal(timers.length, 1);

  timers[0]();
  await new Promise((resolve) => globalThis.setTimeout(resolve, 10));
  assert.equal(tokenCount, 2);
  assert.equal(controller.getState().status, 'connected');
});

test('unconfigured voice server falls back cleanly to unavailable state', async () => {
  const controller = createVoiceChatController({
    fetchToken: async () => {
      const err = new Error('Voice chat is not configured on this server yet. Text chat remains available.');
      err.code = 'VOICE_NOT_CONFIGURED';
      throw err;
    },
    requestMicPermission: async () => true,
    createTransport: () => null,
  });

  await controller.join();
  assert.equal(controller.getState().status, 'unavailable');
  assert.match(controller.getState().statusMessage ?? '', /text chat remains available/i);
});
