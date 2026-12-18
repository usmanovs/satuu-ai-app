-- Stop other bots' chats from leaking into the Satuu inbox for good (Seyitbek, 2026-12-18: "why this keeps happening").
-- Why it kept happening:
--   1. wa_numbers.workspace defaulted to 'satuu', so every new client number showed in the inbox until someone moved it.
--   2. The inbox hid other workspaces in the browser, using the numbers list. When that list was empty (still loading,
--      failed, or a manager whose RLS hides shared numbers) nothing was hidden.
-- Fix:
--   1. New numbers default to 'client' (hidden). Only a number set to 'satuu' on purpose shows in the inbox.
--      The fixed list of workspaces is replaced by a name format, so a new client needs no migration.
--   2. inbox_number_ids() tells the browser which numbers belong to the inbox, whatever the user's number RLS is;
--      listConversations fetches only those chats (src/lib/liveBackend.ts). If it fails the list shows an error, not every chat.
alter table public.wa_numbers alter column workspace set default 'client';
alter table public.wa_numbers drop constraint if exists wa_numbers_workspace_check;
alter table public.wa_numbers add constraint wa_numbers_workspace_check check (workspace ~ '^[a-z][a-z0-9_]{1,30}$');

create or replace function public.inbox_number_ids()
returns setof uuid
language sql stable security definer set search_path = ''
as $$
  select n.id from public.wa_numbers n
   where n.workspace = 'satuu'
     and n.business_id in (select m.business_id from public.business_memberships m where m.user_id = auth.uid() and m.active);
$$;
revoke all on function public.inbox_number_ids() from public, anon;
grant execute on function public.inbox_number_ids() to authenticated;
