/**
 * Central availability flags for redesigned UI features.
 * Phase 9B2 features are backed by Supabase + Cloudflare Worker implementations.
 * Phase 10 voiceChat, Phase 12 UNO, and Phase 13 Carrom are now enabled; keep moreGames false for future games.
 */
export const featureAvailability = {
  quickClash: true,
  roomSpectatorRestrictions: true,
  uno: true,
  carrom: true,
  moreGames: false,
  liveCircleRooms: true,
  inviteToRoom: true,
  unoNotifications: true,
  avatarPresets: true,
  roomInviteAlerts: true,
  lowDataMode: true,
  friendsTabBadge: true,
  voiceChat: true,
} as const;

export type FeatureKey = keyof typeof featureAvailability;
