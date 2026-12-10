import { useEffect, useMemo, useRef, useState } from 'react';
import { requestRecordingPermissionsAsync } from 'expo-audio';
import {
  createVoiceChatController,
  type VoiceChatController,
  type VoiceChatState,
  type VoiceInputMode,
  type VoiceTokenPayload,
  type VoiceTransport,
  type VoiceTransportCallbacks,
} from '../../lib/voice-chat-controller';

type UseVoiceChatOptions = {
  roomCode: string | null;
  spectator: boolean;
  fetchToken: () => Promise<VoiceTokenPayload>;
};

const INITIAL_STATE: VoiceChatState = {
  status: 'idle',
  mode: 'push_to_talk',
  muted: false,
  pushToTalkActive: false,
  canPublish: true,
  speakingUserIds: [],
  locallyMutedUserIds: [],
  roomName: null,
  statusMessage: null,
  reconnectAttempts: 0,
};

/**
 * Resolves a LiveKit WebRTC transport when the runtime provides one (for example,
 * when WebRTC / LiveKit native modules are linked in the client build).
 * Returns null when WebRTC is unavailable so the controller falls back cleanly
 * without disrupting text chat or crashing the match screen.
 */
function createLiveKitRuntimeTransport(callbacks: VoiceTransportCallbacks): VoiceTransport | null {
  const globalLiveKit = (
    globalThis as typeof globalThis & {
      __FRIENDLY_CLASH_LIVEKIT_FACTORY__?: (cb: VoiceTransportCallbacks) => VoiceTransport;
    }
  ).__FRIENDLY_CLASH_LIVEKIT_FACTORY__;
  if (typeof globalLiveKit === 'function') {
    return globalLiveKit(callbacks);
  }
  return null;
}

export function useVoiceChat({ roomCode, spectator, fetchToken }: UseVoiceChatOptions) {
  const [state, setState] = useState<VoiceChatState>({ ...INITIAL_STATE, canPublish: !spectator });
  const fetchTokenRef = useRef(fetchToken);
  fetchTokenRef.current = fetchToken;

  const controllerRef = useRef<VoiceChatController | null>(null);

  useEffect(() => {
    if (!roomCode) {
      setState({ ...INITIAL_STATE, canPublish: !spectator });
      return;
    }

    const controller = createVoiceChatController({
      spectator,
      fetchToken: () => fetchTokenRef.current(),
      requestMicPermission: async () => {
        const result = await requestRecordingPermissionsAsync();
        return Boolean(result?.granted);
      },
      createTransport: createLiveKitRuntimeTransport,
      onStateChange: setState,
    });
    controllerRef.current = controller;
    setState(controller.getState());

    return () => {
      controllerRef.current = null;
      void controller.leave();
    };
  }, [roomCode, spectator]);

  return useMemo(
    () => ({
      state,
      join: () => controllerRef.current?.join() ?? Promise.resolve(),
      leave: () => controllerRef.current?.leave() ?? Promise.resolve(),
      setMode: (mode: VoiceInputMode) => controllerRef.current?.setMode(mode) ?? Promise.resolve(),
      toggleMute: () => controllerRef.current?.toggleMute() ?? Promise.resolve(),
      setPushToTalkActive: (active: boolean) => controllerRef.current?.setPushToTalkActive(active) ?? Promise.resolve(),
      toggleLocalMuteParticipant: (userId: string) => controllerRef.current?.toggleLocalMuteParticipant(userId),
    }),
    [state],
  );
}
