drop policy if exists "accepted friends can listen to online presence" on realtime.messages;
create policy "accepted friends can listen to online presence"
on realtime.messages for select to authenticated
using (
  realtime.messages.extension = 'presence'
  and (
    (select realtime.topic()) = 'fc-presence:' || (select auth.uid())::text
    or exists (
      select 1
      from public.friendships f
      where f.status = 'accepted'
        and (
          (f.user_low = (select auth.uid()) and f.user_high::text = substring((select realtime.topic()) from '^fc-presence:([0-9a-fA-F-]{36})$'))
          or
          (f.user_high = (select auth.uid()) and f.user_low::text = substring((select realtime.topic()) from '^fc-presence:([0-9a-fA-F-]{36})$'))
        )
    )
  )
);
