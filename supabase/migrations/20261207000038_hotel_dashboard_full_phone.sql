-- A dashboard link can show full guest phone numbers (private links, and the demo link while in test mode) or masked ones.
alter table public.hotel_dashboard_links add column if not exists show_full_phone boolean not null default false;

do $do$
declare d text;
begin
  for d in
    select pg_get_functiondef(p.oid) from pg_proc p
    where p.pronamespace = 'public'::regnamespace
      and p.proname in ('hotel_dashboard', 'hotel_conversations', 'hotel_conversation_messages')
  loop
    d := replace(d,
      '''+'' || left(ct.wa_id, 3) || '' ••• '' || right(ct.wa_id, 2)',
      'case when v_link.show_full_phone then ''+'' || ct.wa_id else ''+'' || left(ct.wa_id, 3) || '' ••• '' || right(ct.wa_id, 2) end');
    d := replace(d,
      '''+'' || left(v_ct.wa_id, 3) || '' ••• '' || right(v_ct.wa_id, 2)',
      'case when v_link.show_full_phone then ''+'' || v_ct.wa_id else ''+'' || left(v_ct.wa_id, 3) || '' ••• '' || right(v_ct.wa_id, 2) end');
    execute d;
  end loop;
end
$do$;
