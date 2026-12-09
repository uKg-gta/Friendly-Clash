/**
 * Central availability flags for redesigned UI features that are not enabled yet.
 * Keep false until the matching backend/product phase has been implemented.
 */
export const featureAvailability = {
  quickClash: false,
  roomSpectatorRestrictions: false,
  uno: false,
  moreGames: false,
  liveCircleRooms: false,
  inviteToRoom: false,
  unoNotifications: false,
  avatarPresets: false,
  roomInviteAlerts: false,
  lowDataMode: false,
  friendsTabBadge: false,
  voiceChat: false,
} as const;
