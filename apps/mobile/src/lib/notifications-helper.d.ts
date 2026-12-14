export declare const PENDING_ROOM_LINK_KEY: string;
export declare const PUSH_TOKEN_STORAGE_KEY: string;
export declare const ANDROID_DEFAULT_CHANNEL_ID: string;

export type PushNotificationType = 'room_invite' | 'turn_alert' | 'friend_online' | 'uno_launch';

export type NotificationPreferenceFlags = {
  room_invite_alerts?: boolean;
  turn_alerts?: boolean;
  friend_online_alerts?: boolean;
  uno_launch_notify?: boolean;
};

export declare function normalizeRoomCode(value: string | null | undefined): string | null;
export declare function buildRoomDeepLink(roomCode: string | null | undefined): string | null;
export declare function parseRoomDeepLink(rawUrl: string | null | undefined): string | null;
export declare function extractRoomCodeFromNotificationData(
  data: Record<string, unknown> | null | undefined,
): string | null;
export declare function buildRoomShareMessage(roomCode: string): string;
export declare function shouldDeliverNotification(
  type: PushNotificationType,
  preferences?: NotificationPreferenceFlags | null,
): boolean;
export declare function isValidExpoPushToken(token: string | null | undefined): boolean;
