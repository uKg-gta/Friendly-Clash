/**
 * Phase 10 Voice Chat state & transport controller (LiveKit-backed, server-issued tokens only).
 * Pure JS module so both React Native and node:test can execute it directly.
 */

const MAX_RECONNECT_ATTEMPTS = 3;

export function createVoiceChatController(options) {
  const {
    fetchToken,
    requestMicPermission,
    createTransport,
    spectator = false,
    onStateChange,
    scheduleTimer = (fn, ms) => globalThis.setTimeout(fn, ms),
    clearTimer = (id) => globalThis.clearTimeout(id),
  } = options;

  let state = {
    status: 'idle',
    mode: 'push_to_talk',
    muted: false,
    pushToTalkActive: false,
    canPublish: !spectator,
    speakingUserIds: [],
    locallyMutedUserIds: [],
    roomName: null,
    statusMessage: null,
    reconnectAttempts: 0,
  };

  let transport = null;
  let intentionalLeave = false;
  let reconnectTimer = null;

  function emit() {
    if (typeof onStateChange === 'function') {
      onStateChange({
        ...state,
        speakingUserIds: [...state.speakingUserIds],
        locallyMutedUserIds: [...state.locallyMutedUserIds],
      });
    }
  }

  function update(patch) {
    state = { ...state, ...patch };
    emit();
  }

  function clearReconnectTimer() {
    if (reconnectTimer !== null) {
      clearTimer(reconnectTimer);
      reconnectTimer = null;
    }
  }

  function shouldMicBeLive() {
    if (state.status !== 'connected') return false;
    if (!state.canPublish || state.muted) return false;
    if (state.mode === 'open_mic') return true;
    return state.pushToTalkActive;
  }

  async function syncMicState() {
    if (!transport) return;
    const enabled = shouldMicBeLive();
    try {
      await transport.setMicrophoneEnabled(enabled);
    } catch {
      // Keep UI state consistent; transport errors are handled on disconnect/reconnect.
    }
  }

  async function connectWithFreshToken() {
    const tokenPayload = await fetchToken();
    const canPublish = Boolean(tokenPayload.canPublish) && !spectator;

    if (transport) {
      try {
        await transport.disconnect();
      } catch {
        // Ignore teardown errors before reconnecting.
      }
      transport = null;
    }

    const nextTransport = createTransport({
      onActiveSpeakersChanged: (userIds) => {
        const filtered = Array.isArray(userIds)
          ? [...new Set(userIds.filter((id) => typeof id === 'string' && !state.locallyMutedUserIds.includes(id)))]
          : [];
        update({ speakingUserIds: filtered });
      },
      onReconnecting: () => {
        if (intentionalLeave) return;
        update({
          status: 'reconnecting',
          pushToTalkActive: false,
          statusMessage: 'Reconnecting voice… Text chat remains active.',
        });
      },
      onReconnected: () => {
        if (intentionalLeave) return;
        update({
          status: 'connected',
          reconnectAttempts: 0,
          statusMessage: null,
        });
        void syncMicState();
      },
      onDisconnected: (reason) => {
        if (intentionalLeave) return;
        scheduleReconnect(reason);
      },
    });

    if (!nextTransport) {
      update({
        status: 'unavailable',
        canPublish,
        roomName: tokenPayload.roomName ?? null,
        statusMessage: 'LiveKit audio transport is unavailable on this device build. Text chat remains available.',
      });
      return;
    }

    transport = nextTransport;
    await transport.connect(tokenPayload.url, tokenPayload.token);

    if (intentionalLeave) {
      try {
        await transport.disconnect();
      } catch {
        // Ignore cleanup errors.
      }
      transport = null;
      return;
    }

    update({
      status: 'connected',
      canPublish,
      roomName: tokenPayload.roomName ?? null,
      reconnectAttempts: 0,
      statusMessage: canPublish ? null : 'Listening only — spectators cannot transmit audio.',
    });
    await syncMicState();
  }

  function scheduleReconnect(reason) {
    clearReconnectTimer();
    const nextAttempt = state.reconnectAttempts + 1;
    if (nextAttempt > MAX_RECONNECT_ATTEMPTS) {
      update({
        status: 'unavailable',
        pushToTalkActive: false,
        speakingUserIds: [],
        statusMessage: reason || 'Voice connection dropped and could not recover. Text chat remains available.',
      });
      return;
    }

    update({
      status: 'reconnecting',
      pushToTalkActive: false,
      speakingUserIds: [],
      reconnectAttempts: nextAttempt,
      statusMessage: `Reconnecting voice (${nextAttempt}/${MAX_RECONNECT_ATTEMPTS})… Text chat remains active.`,
    });

    const delayMs = Math.min(1_000 * 2 ** (nextAttempt - 1), 4_000);
    reconnectTimer = scheduleTimer(() => {
      reconnectTimer = null;
      if (intentionalLeave) return;
      void connectWithFreshToken().catch((error) => {
        if (intentionalLeave) return;
        const message = error instanceof Error ? error.message : 'Voice reconnect failed.';
        scheduleReconnect(message);
      });
    }, delayMs);
  }

  async function join() {
    if (state.status === 'connecting' || state.status === 'connected' || state.status === 'requesting_permission') {
      return;
    }
    intentionalLeave = false;
    clearReconnectTimer();

    if (!spectator) {
      update({
        status: 'requesting_permission',
        statusMessage: 'Checking microphone permission…',
      });
      let granted;
      try {
        granted = Boolean(await requestMicPermission());
      } catch {
        granted = false;
      }
      if (!granted) {
        update({
          status: 'permission_denied',
          pushToTalkActive: false,
          statusMessage:
            'Microphone permission was denied. Enable it in Android Settings to use voice chat — text chat is still active.',
        });
        return;
      }
    }

    update({
      status: 'connecting',
      statusMessage: 'Connecting to room voice…',
    });

    try {
      await connectWithFreshToken();
    } catch (error) {
      const code = typeof error === 'object' && error !== null && 'code' in error ? String(error.code) : '';
      const message =
        error instanceof Error && error.message
          ? error.message
          : 'Voice chat is unavailable right now. Text chat remains available.';
      update({
        status: code === 'VOICE_NOT_CONFIGURED' || code === 'VOICE_UNAVAILABLE' ? 'unavailable' : 'error',
        pushToTalkActive: false,
        speakingUserIds: [],
        statusMessage: message,
      });
    }
  }

  async function leave() {
    intentionalLeave = true;
    clearReconnectTimer();
    const active = transport;
    transport = null;
    if (active) {
      try {
        await active.disconnect();
      } catch {
        // Ignore disconnect errors on teardown.
      }
    }
    update({
      status: 'idle',
      pushToTalkActive: false,
      speakingUserIds: [],
      roomName: null,
      statusMessage: null,
      reconnectAttempts: 0,
    });
  }

  async function setMode(nextMode) {
    if (nextMode !== 'push_to_talk' && nextMode !== 'open_mic') return;
    if (!state.canPublish) return;
    update({
      mode: nextMode,
      pushToTalkActive: nextMode === 'push_to_talk' ? false : state.pushToTalkActive,
    });
    await syncMicState();
  }

  async function toggleMute() {
    if (!state.canPublish) return;
    const nextMuted = !state.muted;
    update({
      muted: nextMuted,
      pushToTalkActive: nextMuted ? false : state.pushToTalkActive,
    });
    await syncMicState();
  }

  async function setPushToTalkActive(active) {
    if (state.mode !== 'push_to_talk' || !state.canPublish || state.muted || state.status !== 'connected') {
      if (state.pushToTalkActive) {
        update({ pushToTalkActive: false });
        await syncMicState();
      }
      return;
    }
    update({ pushToTalkActive: Boolean(active) });
    await syncMicState();
  }

  function toggleLocalMuteParticipant(userId) {
    if (typeof userId !== 'string' || !userId) return;
    const exists = state.locallyMutedUserIds.includes(userId);
    const nextMuted = exists
      ? state.locallyMutedUserIds.filter((id) => id !== userId)
      : [...state.locallyMutedUserIds, userId];
    if (transport && typeof transport.setParticipantMuted === 'function') {
      try {
        transport.setParticipantMuted(userId, !exists);
      } catch {
        // Best-effort local audio mute.
      }
    }
    update({
      locallyMutedUserIds: nextMuted,
      speakingUserIds: state.speakingUserIds.filter((id) => !nextMuted.includes(id)),
    });
  }

  function getState() {
    return {
      ...state,
      speakingUserIds: [...state.speakingUserIds],
      locallyMutedUserIds: [...state.locallyMutedUserIds],
    };
  }

  return {
    join,
    leave,
    setMode,
    toggleMute,
    setPushToTalkActive,
    toggleLocalMuteParticipant,
    getState,
  };
}
