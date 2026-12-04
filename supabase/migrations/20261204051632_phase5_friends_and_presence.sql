alter table public.profiles add column friend_code text;

update public.profiles
set friend_code = substr(replace(gen_random_uuid()::text, '-', ''), 1, 16)
where friend_code is null;

alter table public.profiles
  alter column friend_code set default substr(replace(gen_random_uuid()::text, '-', ''), 1, 16),
  alter column friend_code set not null;

alter table public.profiles
  add constraint profiles_friend_code_format check (friend_code ~ '^[a-f0-9]{16}$');

create unique index profiles_friend_code_unique on public.profiles (friend_code);

create table public.friendships (
  user_low uuid not null references public.profiles (id) on delete cascade,
  user_high uuid not null references public.profiles (id) on delete cascade,
  requested_by uuid not null references public.profiles (id) on delete cascade,
  status text not null default 'pending',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint friendships_pair_order check (user_low < user_high),
  constraint friendships_requester_in_pair check (requested_by in (user_low, user_high)),
  constraint friendships_status_check check (status in ('pending', 'accepted', 'declined')),
  primary key (user_low, user_high)
);

create index friendships_user_low_status_idx on public.friendships (user_low, status);
create index friendships_user_high_status_idx on public.friendships (user_high, status);

create table public.user_blocks (
  blocker_id uuid not null references public.profiles (id) on delete cascade,
  blocked_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  constraint user_blocks_not_self check (blocker_id <> blocked_id),
  primary key (blocker_id, blocked_id)
);

create index user_blocks_blocked_id_idx on public.user_blocks (blocked_id);

alter table public.friendships enable row level security;
alter table public.user_blocks enable row level security;

revoke all on table public.friendships from anon, authenticated;
grant select on table public.friendships to authenticated;
revoke all on table public.user_blocks from anon, authenticated;

create policy "participants can read their friendship rows"
on public.friendships for select to authenticated
using ((select auth.uid()) in (user_low, user_high));

create schema if not exists private;
revoke all on schema private from public, anon, authenticated;
grant usage on schema private to authenticated;

create or replace function private.fc_get_my_friend_code()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select p.friend_code
  from public.profiles p
  where p.id = (select auth.uid())
$$;

create or replace function private.fc_search_friend_profiles(p_query text)
returns table (
  user_id uuid,
  username text,
  display_name text,
  avatar_path text,
  friendship_status text,
  request_direction text
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_query text;
begin
  if v_uid is null then
    raise exception 'You must be signed in to search for friends.' using errcode = '28000';
  end if;

  v_query := lower(regexp_replace(btrim(coalesce(p_query, '')), '^@', ''));
  if v_query !~ '^[a-z0-9_]{3,20}$' and v_query !~ '^[a-f0-9]{16}$' then
    raise exception 'Enter an exact username or a 16-character friend code.' using errcode = '22023';
  end if;

  return query
  select
    p.id,
    p.username,
    p.display_name,
    p.avatar_path,
    case when f.status in ('pending', 'accepted') then f.status else 'none' end,
    case
      when f.status = 'pending' and f.requested_by = v_uid then 'outgoing'
      when f.status = 'pending' and f.requested_by <> v_uid then 'incoming'
      else null
    end
  from public.profiles p
  left join public.friendships f
    on f.user_low = least(v_uid, p.id)
   and f.user_high = greatest(v_uid, p.id)
  where p.id <> v_uid
    and (p.username = v_query or p.friend_code = v_query)
    and not exists (
      select 1
      from public.user_blocks b
      where (b.blocker_id = v_uid and b.blocked_id = p.id)
         or (b.blocker_id = p.id and b.blocked_id = v_uid)
    )
  limit 1;
end;
$$;

create or replace function private.fc_get_friend_connections()
returns table (
  user_id uuid,
  username text,
  display_name text,
  avatar_path text,
  status text,
  direction text,
  created_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  select c.user_id, c.username, c.display_name, c.avatar_path, c.status, c.direction, c.created_at
  from (
    select
      p.id as user_id,
      p.username,
      p.display_name,
      p.avatar_path,
      f.status,
      case
        when f.status = 'accepted' then 'friend'
        when f.requested_by = (select auth.uid()) then 'outgoing'
        else 'incoming'
      end as direction,
      f.created_at
    from public.friendships f
    join public.profiles p
      on p.id = case when f.user_low = (select auth.uid()) then f.user_high else f.user_low end
    where (f.user_low = (select auth.uid()) or f.user_high = (select auth.uid()))
      and f.status in ('pending', 'accepted')

    union all

    select
      p.id as user_id,
      p.username,
      p.display_name,
      p.avatar_path,
      'blocked'::text as status,
      'blocked'::text as direction,
      b.created_at
    from public.user_blocks b
    join public.profiles p on p.id = b.blocked_id
    where b.blocker_id = (select auth.uid())
  ) c
  order by c.created_at desc
$$;

create or replace function private.fc_send_friend_request(p_target_user_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_low uuid;
  v_high uuid;
  v_status text;
  v_requested_by uuid;
begin
  if v_uid is null then
    raise exception 'You must be signed in to add friends.' using errcode = '28000';
  end if;
  if p_target_user_id is null or p_target_user_id = v_uid then
    raise exception 'Choose another player.' using errcode = '22023';
  end if;
  if not exists (select 1 from public.profiles p where p.id = p_target_user_id) then
    raise exception 'Player not found.' using errcode = 'P0002';
  end if;
  if exists (
    select 1 from public.user_blocks b
    where (b.blocker_id = v_uid and b.blocked_id = p_target_user_id)
       or (b.blocker_id = p_target_user_id and b.blocked_id = v_uid)
  ) then
    raise exception 'A blocked relationship prevents this friend request.' using errcode = '42501';
  end if;

  v_low := least(v_uid, p_target_user_id);
  v_high := greatest(v_uid, p_target_user_id);

  insert into public.friendships (user_low, user_high, requested_by, status)
  values (v_low, v_high, v_uid, 'pending')
  on conflict (user_low, user_high) do nothing;

  if found then
    return;
  end if;

  select f.status, f.requested_by
    into v_status, v_requested_by
  from public.friendships f
  where f.user_low = v_low and f.user_high = v_high
  for update;

  if v_status = 'declined' then
    update public.friendships
    set requested_by = v_uid, status = 'pending', updated_at = now()
    where user_low = v_low and user_high = v_high;
  elsif v_status = 'pending' and v_requested_by = v_uid then
    return;
  elsif v_status = 'pending' then
    raise exception 'This player already sent you a request. Accept it instead.' using errcode = 'P0001';
  else
    raise exception 'You are already friends.' using errcode = 'P0001';
  end if;
end;
$$;

create or replace function private.fc_respond_friend_request(p_requester_user_id uuid, p_accept boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_low uuid;
  v_high uuid;
  v_status text;
  v_requested_by uuid;
begin
  if v_uid is null then
    raise exception 'You must be signed in to respond to friend requests.' using errcode = '28000';
  end if;
  if p_requester_user_id is null or p_requester_user_id = v_uid then
    raise exception 'Invalid friend request.' using errcode = '22023';
  end if;

  v_low := least(v_uid, p_requester_user_id);
  v_high := greatest(v_uid, p_requester_user_id);

  select f.status, f.requested_by
    into v_status, v_requested_by
  from public.friendships f
  where f.user_low = v_low and f.user_high = v_high
  for update;

  if not found or v_status <> 'pending' or v_requested_by <> p_requester_user_id then
    raise exception 'There is no incoming request from this player.' using errcode = 'P0001';
  end if;

  update public.friendships
  set status = case when p_accept then 'accepted' else 'declined' end,
      updated_at = now()
  where user_low = v_low and user_high = v_high;
end;
$$;

create or replace function private.fc_remove_friend(p_other_user_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'You must be signed in.' using errcode = '28000';
  end if;
  if p_other_user_id is null or p_other_user_id = v_uid then
    raise exception 'Choose another player.' using errcode = '22023';
  end if;

  delete from public.friendships f
  where f.user_low = least(v_uid, p_other_user_id)
    and f.user_high = greatest(v_uid, p_other_user_id)
    and (f.status = 'accepted' or (f.status = 'pending' and f.requested_by = v_uid));

  if not found then
    raise exception 'No friend or outgoing request was found.' using errcode = 'P0001';
  end if;
end;
$$;

create or replace function private.fc_block_user(p_target_user_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'You must be signed in.' using errcode = '28000';
  end if;
  if p_target_user_id is null or p_target_user_id = v_uid then
    raise exception 'Choose another player.' using errcode = '22023';
  end if;
  if not exists (select 1 from public.profiles p where p.id = p_target_user_id) then
    raise exception 'Player not found.' using errcode = 'P0002';
  end if;

  insert into public.user_blocks (blocker_id, blocked_id)
  values (v_uid, p_target_user_id)
  on conflict (blocker_id, blocked_id) do nothing;

  delete from public.friendships f
  where f.user_low = least(v_uid, p_target_user_id)
    and f.user_high = greatest(v_uid, p_target_user_id);
end;
$$;

create or replace function private.fc_unblock_user(p_target_user_id uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  delete from public.user_blocks b
  where b.blocker_id = (select auth.uid())
    and b.blocked_id = p_target_user_id
$$;

grant execute on function private.fc_get_my_friend_code() to authenticated;
grant execute on function private.fc_search_friend_profiles(text) to authenticated;
grant execute on function private.fc_get_friend_connections() to authenticated;
grant execute on function private.fc_send_friend_request(uuid) to authenticated;
grant execute on function private.fc_respond_friend_request(uuid, boolean) to authenticated;
grant execute on function private.fc_remove_friend(uuid) to authenticated;
grant execute on function private.fc_block_user(uuid) to authenticated;
grant execute on function private.fc_unblock_user(uuid) to authenticated;

create or replace function public.get_my_friend_code()
returns text language sql stable security invoker set search_path = ''
as $$ select private.fc_get_my_friend_code() $$;

create or replace function public.search_friend_profiles(p_query text)
returns table (user_id uuid, username text, display_name text, avatar_path text, friendship_status text, request_direction text)
language sql stable security invoker set search_path = ''
as $$ select * from private.fc_search_friend_profiles(p_query) $$;

create or replace function public.get_friend_connections()
returns table (user_id uuid, username text, display_name text, avatar_path text, status text, direction text, created_at timestamptz)
language sql stable security invoker set search_path = ''
as $$ select * from private.fc_get_friend_connections() $$;

create or replace function public.send_friend_request(p_target_user_id uuid)
returns void language sql security invoker set search_path = ''
as $$ select private.fc_send_friend_request(p_target_user_id) $$;

create or replace function public.respond_friend_request(p_requester_user_id uuid, p_accept boolean)
returns void language sql security invoker set search_path = ''
as $$ select private.fc_respond_friend_request(p_requester_user_id, p_accept) $$;

create or replace function public.remove_friend(p_other_user_id uuid)
returns void language sql security invoker set search_path = ''
as $$ select private.fc_remove_friend(p_other_user_id) $$;

create or replace function public.block_user(p_target_user_id uuid)
returns void language sql security invoker set search_path = ''
as $$ select private.fc_block_user(p_target_user_id) $$;

create or replace function public.unblock_user(p_target_user_id uuid)
returns void language sql security invoker set search_path = ''
as $$ select private.fc_unblock_user(p_target_user_id) $$;

revoke all on function public.get_my_friend_code() from public, anon;
revoke all on function public.search_friend_profiles(text) from public, anon;
revoke all on function public.get_friend_connections() from public, anon;
revoke all on function public.send_friend_request(uuid) from public, anon;
revoke all on function public.respond_friend_request(uuid, boolean) from public, anon;
revoke all on function public.remove_friend(uuid) from public, anon;
revoke all on function public.block_user(uuid) from public, anon;
revoke all on function public.unblock_user(uuid) from public, anon;

grant execute on function public.get_my_friend_code() to authenticated;
grant execute on function public.search_friend_profiles(text) to authenticated;
grant execute on function public.get_friend_connections() to authenticated;
grant execute on function public.send_friend_request(uuid) to authenticated;
grant execute on function public.respond_friend_request(uuid, boolean) to authenticated;
grant execute on function public.remove_friend(uuid) to authenticated;
grant execute on function public.block_user(uuid) to authenticated;
grant execute on function public.unblock_user(uuid) to authenticated;

drop policy if exists "accepted friends can listen to online presence" on realtime.messages;
create policy "accepted friends can listen to online presence"
on realtime.messages for select to authenticated
using (
  realtime.messages.extension = 'presence'
  and exists (
    select 1
    from public.friendships f
    where f.status = 'accepted'
      and (
        (f.user_low = (select auth.uid()) and f.user_high::text = substring((select realtime.topic()) from '^fc-presence:([0-9a-fA-F-]{36})$'))
        or
        (f.user_high = (select auth.uid()) and f.user_low::text = substring((select realtime.topic()) from '^fc-presence:([0-9a-fA-F-]{36})$'))
      )
  )
);

drop policy if exists "users can publish only their own online presence" on realtime.messages;
create policy "users can publish only their own online presence"
on realtime.messages for insert to authenticated
with check (
  realtime.messages.extension = 'presence'
  and (select realtime.topic()) = 'fc-presence:' || (select auth.uid())::text
);
