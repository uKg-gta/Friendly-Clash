export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

type ProfileRow = {
  id: string;
  username: string;
  display_name: string;
  avatar_path: string | null;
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
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          username?: string;
          display_name?: string;
          avatar_path?: string | null;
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
    };
    Enums: { [_ in never]: never };
    CompositeTypes: { [_ in never]: never };
  };
};
