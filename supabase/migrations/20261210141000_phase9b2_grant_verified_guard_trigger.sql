-- Grant execute on is_verified guard trigger function to authenticated users
-- so normal profile updates succeed while is_verified mutations remain blocked.
grant execute on function private.fc_guard_profile_is_verified() to authenticated;
