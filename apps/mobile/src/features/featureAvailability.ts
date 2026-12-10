/**
 * Central availability flags for redesigned UI features.
 * Phase 9B2 features are now backed by Supabase + Cloudflare Worker implementations.
 * Keep false for future phases (Phase 12+ UNO & additional games). Phase 10 voiceChat is now enabled.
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
  voiceChat: true,
} as const;

export type FeatureKey = keyof typeof featureAvailability;
