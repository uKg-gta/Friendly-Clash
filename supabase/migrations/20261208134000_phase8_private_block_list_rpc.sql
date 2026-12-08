create or replace function private.fc_get_my_block_list()
returns uuid[]
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(array_agg(b.blocked_id order by b.blocked_id), '{}'::uuid[])
  from public.user_blocks b
  where b.blocker_id = (select auth.uid())
$$;

revoke all on function private.fc_get_my_block_list() from public, anon;
grant execute on function private.fc_get_my_block_list() to authenticated;

create or replace function public.get_my_block_list()
returns uuid[]
language sql
stable
security invoker
set search_path = ''
as $$
  select private.fc_get_my_block_list()
$$;

revoke all on function public.get_my_block_list() from public, anon;
grant execute on function public.get_my_block_list() to authenticated;
