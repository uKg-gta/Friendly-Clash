export type VoiceStatus =
  | 'idle'
  | 'requesting_permission'
  | 'permission_denied'
  | 'connecting'
  | 'connected'
  | 'reconnecting'
  | 'unavailable'
  | 'error';

export type VoiceInputMode = 'push_to_talk' | 'open_mic';

export type VoiceTokenPayload = {
  url: string;
  token: string;
  roomName: string;
  identity: string;
  displayName: string;
  role: 'player' | 'spectator';
  canPublish: boolean;
  expiresAt: string;
};

export type VoiceChatState = {
  status: VoiceStatus;
  mode: VoiceInputMode;
  muted: boolean;
  pushToTalkActive: boolean;
  canPublish: boolean;
  speakingUserIds: string[];
  locallyMutedUserIds: string[];
  roomName: string | null;
  statusMessage: string | null;
  reconnectAttempts: number;
};

export type VoiceTransportCallbacks = {
  onActiveSpeakersChanged: (userIds: string[]) => void;
  onReconnecting: () => void;
  onReconnected: () => void;
  onDisconnected: (reason?: string) => void;
};

export type VoiceTransport = {
  connect(url: string, token: string): Promise<void>;
  disconnect(): Promise<void>;
  setMicrophoneEnabled(enabled: boolean): Promise<void>;
  setParticipantMuted?(userId: string, muted: boolean): void;
};

export type VoiceChatController = {
  join(): Promise<void>;
  leave(): Promise<void>;
  setMode(mode: VoiceInputMode): Promise<void>;
  toggleMute(): Promise<void>;
  setPushToTalkActive(active: boolean): Promise<void>;
  toggleLocalMuteParticipant(userId: string): void;
  getState(): VoiceChatState;
};

export type VoiceChatControllerOptions = {
  fetchToken: () => Promise<VoiceTokenPayload>;
  requestMicPermission: () => Promise<boolean>;
  createTransport: (callbacks: VoiceTransportCallbacks) => VoiceTransport | null;
  spectator?: boolean;
  onStateChange?: (state: VoiceChatState) => void;
  scheduleTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (id: unknown) => void;
};

export function createVoiceChatController(options: VoiceChatControllerOptions): VoiceChatController;
