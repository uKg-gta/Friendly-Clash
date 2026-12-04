revoke update on table public.profiles from authenticated;
grant update (id, username, display_name, avatar_path) on table public.profiles to authenticated;
