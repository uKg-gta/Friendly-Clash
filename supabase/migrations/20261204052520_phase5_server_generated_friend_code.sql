revoke insert on table public.profiles from authenticated;
grant insert (id, username, display_name, avatar_path) on table public.profiles to authenticated;
