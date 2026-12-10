import { useEffect, useMemo, useRef, useState } from 'react';
import { requestRecordingPermissionsAsync } from 'expo-audio';
import { AudioSession, AndroidAudioTypePresets } from '@livekit/react-native';
import { Room, RoomEvent, Track, type Participant, type RemoteTrackPublication } from 'livekit-client';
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

function applyParticipantAudioMute(room: Room, userId: string, muted: boolean) {
  for (const participant of room.remoteParticipants.values()) {
    if (participant.identity !== userId) continue;
    for (const publication of participant.audioTrackPublications.values()) {
      const remotePub = publication as RemoteTrackPublication;
      if (typeof remotePub.setSubscribed === 'function') {
        remotePub.setSubscribed(!muted);
      }
      const audioTrack = remotePub.audioTrack as { setVolume?: (volume: number) => void } | undefined;
      if (audioTrack && typeof audioTrack.setVolume === 'function') {
        audioTrack.setVolume(muted ? 0 : 1);
      }
    }
  }
}

/**
 * Creates a LiveKit WebRTC voice transport backed by @livekit/react-native and livekit-client.
 * Respects a test/runtime override via __FRIENDLY_CLASH_LIVEKIT_FACTORY__ if present, and
 * falls back to null if WebRTC globals are unavailable in the current runtime.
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

  if (typeof (globalThis as Record<string, unknown>).RTCPeerConnection !== 'function') {
    return null;
  }

  let room: Room | null = null;
  let audioSessionStarted = false;
  const locallyMutedIds = new Set<string>();

  const handleActiveSpeakers = (speakers: Participant[]) => {
    const ids = speakers.map((speaker) => speaker.identity).filter((id): id is string => Boolean(id));
    callbacks.onActiveSpeakersChanged(ids);
  };

  const handleReconnecting = () => {
    callbacks.onReconnecting();
  };

  const handleReconnected = () => {
    callbacks.onReconnected();
  };

  const handleDisconnected = () => {
    callbacks.onDisconnected('Voice connection dropped.');
  };

  const handleTrackPublished = (publication: RemoteTrackPublication, participant: Participant) => {
    if (publication.kind === Track.Kind.Audio && locallyMutedIds.has(participant.identity)) {
      if (typeof publication.setSubscribed === 'function') {
        publication.setSubscribed(false);
      }
    }
  };

  const handleTrackSubscribed = (_track: unknown, publication: RemoteTrackPublication, participant: Participant) => {
    if (publication.kind === Track.Kind.Audio && locallyMutedIds.has(participant.identity)) {
      applyParticipantAudioMute(room!, participant.identity, true);
    }
  };

  return {
    async connect(url: string, token: string): Promise<void> {
      try {
        await AudioSession.configureAudio({
          android: {
            audioTypeOptions: AndroidAudioTypePresets.communication,
          },
        });
        await AudioSession.startAudioSession();
        audioSessionStarted = true;
      } catch {
        // Best-effort audio session configuration; continue connecting to LiveKit.
      }

      const nextRoom = new Room({
        adaptiveStream: false,
        dynacast: false,
      });
      room = nextRoom;

      nextRoom.on(RoomEvent.ActiveSpeakersChanged, handleActiveSpeakers);
      nextRoom.on(RoomEvent.Reconnecting, handleReconnecting);
      nextRoom.on(RoomEvent.Reconnected, handleReconnected);
      nextRoom.on(RoomEvent.Disconnected, handleDisconnected);
      nextRoom.on(RoomEvent.TrackPublished, handleTrackPublished);
      nextRoom.on(RoomEvent.TrackSubscribed, handleTrackSubscribed);

      try {
        await nextRoom.connect(url, token, { autoSubscribe: true });
      } catch (error) {
        nextRoom.off(RoomEvent.ActiveSpeakersChanged, handleActiveSpeakers);
        nextRoom.off(RoomEvent.Reconnecting, handleReconnecting);
        nextRoom.off(RoomEvent.Reconnected, handleReconnected);
        nextRoom.off(RoomEvent.Disconnected, handleDisconnected);
        nextRoom.off(RoomEvent.TrackPublished, handleTrackPublished);
        nextRoom.off(RoomEvent.TrackSubscribed, handleTrackSubscribed);
        room = null;
        if (audioSessionStarted) {
          audioSessionStarted = false;
          void AudioSession.stopAudioSession().catch(() => undefined);
        }
        throw error;
      }
    },

    async disconnect(): Promise<void> {
      const activeRoom = room;
      room = null;
      if (activeRoom) {
        activeRoom.off(RoomEvent.ActiveSpeakersChanged, handleActiveSpeakers);
        activeRoom.off(RoomEvent.Reconnecting, handleReconnecting);
        activeRoom.off(RoomEvent.Reconnected, handleReconnected);
        activeRoom.off(RoomEvent.Disconnected, handleDisconnected);
        activeRoom.off(RoomEvent.TrackPublished, handleTrackPublished);
        activeRoom.off(RoomEvent.TrackSubscribed, handleTrackSubscribed);
        try {
          await activeRoom.disconnect();
        } catch {
          // Ignore teardown errors on already-closed rooms.
        }
      }
      if (audioSessionStarted) {
        audioSessionStarted = false;
        try {
          await AudioSession.stopAudioSession();
        } catch {
          // Ignore audio session stop errors.
        }
      }
    },

    async setMicrophoneEnabled(enabled: boolean): Promise<void> {
      if (!room) return;
      await room.localParticipant.setMicrophoneEnabled(enabled);
    },

    setParticipantMuted(userId: string, muted: boolean): void {
      if (muted) locallyMutedIds.add(userId);
      else locallyMutedIds.delete(userId);
      if (room) {
        applyParticipantAudioMute(room, userId, muted);
      }
    },
  };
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
