export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

type ProfileRow = {
  id: string;
  username: string;
  display_name: string;
  avatar_path: string | null;
  avatar_preset: string | null;
  is_verified: boolean;
  last_seen_at: string | null;
  activity_status: string | null;
  share_activity: boolean;
  friend_code: string;
  created_at: string;
  updated_at: string;
};

export type FriendConnection = {
  user_id: string;
  username: string;
  display_name: string;
  avatar_path: string | null;
  status: string;
  direction: string;
  created_at: string;
};

export type FriendSearchResult = {
  user_id: string;
  username: string;
  display_name: string;
  avatar_path: string | null;
  friendship_status: string;
  request_direction: string | null;
};

export type FriendSocialDetail = {
  friend_id: string;
  is_verified: boolean;
  avatar_preset: string | null;
  last_seen_at: string | null;
  activity_status: string | null;
  mutual_friends_count: number;
};

export type LiveCircleRoom = {
  room_code: string;
  host_user_id: string;
  host_username: string;
  host_display_name: string;
  host_avatar_path: string | null;
  host_avatar_preset: string | null;
  host_is_verified: boolean;
  game: string;
  ruleset:
    | 'classic'
    | 'quick_clash'
    | 'freestyle'
    | 'group_discussion'
    | 'round_robin'
    | 'indian_mix'
    | '301'
    | '501'
    | 'high_score'
    | 'best_of_3'
    | 'best_of_5';
  phase: 'lobby' | 'playing' | 'finished';
  player_count: number;
  max_players: number;
  allow_spectators: boolean;
  updated_at: string;
};

export type RoomInvitation = {
  id: string;
  room_code: string;
  game: string;
  ruleset:
    | 'classic'
    | 'quick_clash'
    | 'freestyle'
    | 'group_discussion'
    | 'round_robin'
    | 'indian_mix'
    | '301'
    | '501'
    | 'high_score'
    | 'best_of_3'
    | 'best_of_5';
  sender_id: string;
  sender_username: string;
  sender_display_name: string;
  sender_avatar_path: string | null;
  sender_avatar_preset: string | null;
  sender_is_verified: boolean;
  created_at: string;
  expires_at: string;
};

export type NotificationPreferences = {
  room_invite_alerts: boolean;
  uno_launch_notify: boolean;
  friend_request_alerts: boolean;
  turn_alerts: boolean;
  friend_online_alerts: boolean;
  updated_at: string;
};

export type MatchStats = {
  played: number;
  won: number;
  win_rate: number;
  current_streak: number;
  best_streak: number;
};

export type MatchHistoryEntry = {
  match_id: string;
  game: string;
  room_code: string;
  started_at: string | null;
  ended_at: string;
  status: 'finished' | 'abandoned';
  result_summary: Json;
  seat: number;
  colour: 'red' | 'green' | 'yellow' | 'blue';
  placement: number | null;
  won: boolean;
  stats: Json;
};

export type FriendsLeaderboardEntry = {
  user_id: string;
  username: string;
  display_name: string;
  avatar_path: string | null;
  played: number;
  won: number;
  win_rate: number;
  current_streak: number;
  best_streak: number;
};

export type Database = {
  public: {
    Tables: {
      profiles: {
        Row: ProfileRow;
        Insert: {
          id: string;
          username: string;
          display_name: string;
          avatar_path?: string | null;
          avatar_preset?: string | null;
          share_activity?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          username?: string;
          display_name?: string;
          avatar_path?: string | null;
          avatar_preset?: string | null;
          share_activity?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      friendships: {
        Row: {
          user_low: string;
          user_high: string;
          requested_by: string;
          status: string;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          user_low: string;
          user_high: string;
          requested_by: string;
          status?: string;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          user_low?: string;
          user_high?: string;
          requested_by?: string;
          status?: string;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      user_blocks: {
        Row: { blocker_id: string; blocked_id: string; created_at: string };
        Insert: { blocker_id: string; blocked_id: string; created_at?: string };
        Update: { blocker_id?: string; blocked_id?: string; created_at?: string };
        Relationships: [];
      };
      push_tokens: {
        Row: {
          id: string;
          user_id: string;
          expo_push_token: string;
          platform: 'android' | 'ios' | 'web';
          device_name: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          expo_push_token: string;
          platform?: 'android' | 'ios' | 'web';
          device_name?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          expo_push_token?: string;
          platform?: 'android' | 'ios' | 'web';
          device_name?: string | null;
          updated_at?: string;
        };
        Relationships: [];
      };
      matches: {
        Row: {
          id: string;
          game: string;
          room_code: string;
          started_at: string;
          ended_at: string;
          status: 'finished' | 'abandoned';
          result_summary: Json;
          idempotency_hash: string;
          created_at: string;
        };
        Insert: never;
        Update: never;
        Relationships: [];
      };
      match_players: {
        Row: {
          match_id: string;
          user_id: string;
          seat: number;
          colour: 'red' | 'green' | 'yellow' | 'blue';
          placement: number | null;
          won: boolean;
          stats: Json;
        };
        Insert: never;
        Update: never;
        Relationships: [];
      };
    };
    Views: { [_ in never]: never };
    Functions: {
      get_my_friend_code: { Args: Record<PropertyKey, never>; Returns: string };
      search_friend_profiles: { Args: { p_query: string }; Returns: FriendSearchResult[] };
      get_friend_connections: { Args: Record<PropertyKey, never>; Returns: FriendConnection[] };
      send_friend_request: { Args: { p_target_user_id: string }; Returns: undefined };
      respond_friend_request: { Args: { p_requester_user_id: string; p_accept: boolean }; Returns: undefined };
      remove_friend: { Args: { p_other_user_id: string }; Returns: undefined };
      block_user: { Args: { p_target_user_id: string }; Returns: undefined };
      unblock_user: { Args: { p_target_user_id: string }; Returns: undefined };
      get_my_match_stats: { Args: Record<PropertyKey, never>; Returns: MatchStats[] };
      get_my_match_history: {
        Args: { p_limit?: number; p_before_ended_at?: string | null; p_before_match_id?: string | null };
        Returns: MatchHistoryEntry[];
      };
      get_friends_leaderboard: { Args: { p_limit?: number }; Returns: FriendsLeaderboardEntry[] };
      touch_my_activity: { Args: { p_activity_status?: string }; Returns: undefined };
      set_my_privacy_settings: { Args: { p_share_activity: boolean }; Returns: boolean };
      set_my_avatar_preset: { Args: { p_preset: string | null }; Returns: string | null };
      get_pending_friend_request_count: { Args: Record<PropertyKey, never>; Returns: number };
      get_friend_social_details: { Args: Record<PropertyKey, never>; Returns: FriendSocialDetail[] };
      sync_live_room: {
        Args: {
          p_room_code: string;
          p_ruleset?: string;
          p_visibility?: string;
          p_phase?: string;
          p_player_count?: number;
          p_max_players?: number;
          p_allow_spectators?: boolean;
          p_game?: string;
        };
        Returns: undefined;
      };
      remove_live_room: { Args: { p_room_code: string }; Returns: undefined };
      get_friends_live_rooms: { Args: Record<PropertyKey, never>; Returns: LiveCircleRoom[] };
      send_room_invitation: {
        Args: { p_recipient_id: string; p_room_code: string; p_ruleset?: string; p_game?: string };
        Returns: string;
      };
      get_my_room_invitations: { Args: Record<PropertyKey, never>; Returns: RoomInvitation[] };
      respond_room_invitation: { Args: { p_invitation_id: string; p_accept: boolean }; Returns: string };
      get_my_notification_preferences: { Args: Record<PropertyKey, never>; Returns: NotificationPreferences[] };
      update_my_notification_preferences: {
        Args: {
          p_room_invite_alerts?: boolean | null;
          p_uno_launch_notify?: boolean | null;
          p_friend_request_alerts?: boolean | null;
          p_turn_alerts?: boolean | null;
          p_friend_online_alerts?: boolean | null;
        };
        Returns: NotificationPreferences[];
      };
      register_push_token: {
        Args: { p_token: string; p_platform?: string; p_device_name?: string | null };
        Returns: string;
      };
      unregister_push_token: { Args: { p_token: string }; Returns: boolean };
    };
    Enums: { [_ in never]: never };
    CompositeTypes: { [_ in never]: never };
  };
};
