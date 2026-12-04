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
    };
    Enums: { [_ in never]: never };
    CompositeTypes: { [_ in never]: never };
  };
};
