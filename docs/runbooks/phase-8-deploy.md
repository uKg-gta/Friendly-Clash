# Phase 8 deployment runbook

Follow these steps in this exact order. Do not skip the production SQL verification gate.

## 1. Apply the Phase 8 migration to production Supabase

In the production Supabase Dashboard, open **SQL Editor** and apply the complete contents of:

`supabase/migrations/20261208134000_phase8_private_block_list_rpc.sql`

Do not apply this migration through the CLI or from a developer machine.

## 2. Run the read-only RPC privilege check

In SQL Editor, run this read-only query:

```sql
select
  to_regprocedure('public.get_my_block_list()') is not null as rpc_exists,
  has_function_privilege('anon', 'public.get_my_block_list()', 'EXECUTE') as anon_can_execute;
```

Proceed only when `rpc_exists = true` and `anon_can_execute = false`. This query does not modify production data or privileges.

## 3. Merge PR #30

After the migration and privilege check pass, obtain the owner's explicit approval and merge PR #30 into `main`. Do not merge before the SQL gate passes.

## 4. Confirm the Worker deployment and health version

Wait for the main-branch Cloudflare Worker deployment workflow to complete successfully. Set `FRIENDLY_CLASH_WORKER_URL` to the deployed Worker production URL (the same base URL configured for the mobile app), then request:

```sh
curl --fail --silent --show-error "${FRIENDLY_CLASH_WORKER_URL%/}/health"
```

Confirm `status` is `ok`, `provider` is `cloudflare-durable-objects`, and `version` / `gitCommitSha` identifies the merge commit deployed from `main`.

## 5. Run the two-account smoke test

Using two distinct, authenticated Friendly Clash accounts on separate devices:

1. Account A creates a room and Account B joins using its room code.
2. Both players mark ready and start a match.
3. Send chat in both directions and verify both accounts receive it.
4. Send a reaction and a player interaction; verify delivery to the intended participants.
5. From Account A, block Account B and verify social delivery is suppressed across Account B's active sessions; unblock and verify delivery resumes.
6. Confirm spectators cannot send chat or player interactions and cannot perform game actions.
7. Finish or abandon the match and confirm social controls close and the room no longer accepts actions.

Record the two-account smoke-test result before treating Phase 8 deployment as complete.
