/**
 * Central availability flags for redesigned UI features.
 * Phase 9B2 features are enabled once backed by authoritative server/database support.
 * Keep false for future phases (Phase 10 voice chat, Phase 12+ UNO & additional games).
 */
export const featureAvailability = {
  quickClash: true,
  roomSpectatorRestrictions: true,
  uno: false,
  moreGames: false,
  liveCircleRooms: true,
  inviteToRoom: true,
  unoNotifications: true,
  avatarPresets: true,
  roomInviteAlerts: true,
  lowDataMode: true,
  friendsTabBadge: true,
  voiceChat: false,
} as const;
