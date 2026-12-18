-- A client dashboard link can show more than one channel: an Instagram account row in
-- wa_numbers points at the client's WhatsApp row through dashboard_parent_id, and the link
-- (which names the WhatsApp row) then also shows the Instagram chats.
-- Instagram contacts (wa_id 'ig:<id>') are shown as "Instagram" instead of a phone number.

alter table public.wa_numbers
  add column if not exists dashboard_parent_id uuid references public.wa_numbers(id);

create or replace function public.hotel_link_number_ids(p_number uuid)
returns uuid[]
language sql
stable
security definer
set search_path to ''
as $$
  select coalesce(array_agg(n.id), array[p_number])
  from public.wa_numbers n
  where n.id = p_number or n.dashboard_parent_id = p_number;
$$;

revoke all on function public.hotel_link_number_ids(uuid) from public, anon, authenticated;

-- Patch the current definitions of the dashboard functions in place, so this migration does
-- not need to restate their long bodies. Each replacement must apply, or the migration fails.
do $mig$
declare
  r record;
  v_def text;
  v_new text;
begin
  for r in
    select p.oid, p.proname
    from pg_proc p join pg_namespace s on s.oid = p.pronamespace
    where s.nspname = 'public'
      and p.proname in ('hotel_conversation_messages', 'hotel_conversations', 'hotel_create_reply', 'hotel_set_state', 'hotel_dashboard')
  loop
    v_def := pg_get_functiondef(r.oid);
    v_new := replace(v_def, 'wa_number_id = v_link.wa_number_id',
                     'wa_number_id = any(public.hotel_link_number_ids(v_link.wa_number_id))');
    v_new := replace(v_new, 'where c.wa_number_id = v_num.id',
                     'where c.wa_number_id = any(public.hotel_link_number_ids(v_num.id))');
    v_new := replace(v_new, 'case when v_link.show_full_phone then ''+'' || ct.wa_id',
                     'case when ct.wa_id like ''ig:%'' then ''Instagram'' when v_link.show_full_phone then ''+'' || ct.wa_id');
    v_new := replace(v_new, 'case when v_link.show_full_phone then ''+'' || v_ct.wa_id',
                     'case when v_ct.wa_id like ''ig:%'' then ''Instagram'' when v_link.show_full_phone then ''+'' || v_ct.wa_id');
    if v_new = v_def then
      raise exception 'dashboard_linked_numbers: nothing replaced in %', r.proname;
    end if;
    execute v_new;
  end loop;
end
$mig$;
