-- Conversation list and transcript for the hotel dashboard link. Read-only, scoped to the linked number, phone numbers masked.
create or replace function public.hotel_conversations(p_token_hash text, p_limit int default 100)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_link public.hotel_dashboard_links;
  v_out jsonb;
begin
  select * into v_link from public.hotel_dashboard_links where token_hash = p_token_hash and revoked_at is null;
  if not found then raise exception 'invalid_link'; end if;
  select coalesce(jsonb_agg(r order by r.last_at desc), '[]'::jsonb) into v_out from (
    select c.id,
           coalesce(nullif(ct.display_name, ''), 'Гость') as name,
           '+' || left(ct.wa_id, 3) || ' ••• ' || right(ct.wa_id, 2) as guest,
           case when c.state = 'human_handling' then 'reception'
                when c.manager_needed_at is not null or c.state = 'human_requested' then 'waiting'
                else 'ai' end as status,
           c.last_message_at as last_at,
           (select count(*) from public.messages m where m.conversation_id = c.id and not m.is_placeholder) as messages,
           left(coalesce((select m.body from public.messages m where m.conversation_id = c.id and not m.is_placeholder order by m.created_at desc limit 1), ''), 120) as preview,
           (select m.direction from public.messages m where m.conversation_id = c.id and not m.is_placeholder order by m.created_at desc limit 1) as last_direction
    from public.conversations c
    join public.contacts ct on ct.id = c.contact_id
    where c.wa_number_id = v_link.wa_number_id and ct.wa_id not like '99900%'
      and exists (select 1 from public.messages m where m.conversation_id = c.id and not m.is_placeholder)
    order by c.last_message_at desc nulls last
    limit least(greatest(coalesce(p_limit, 100), 1), 200)) r;
  return v_out;
end;
$$;

create or replace function public.hotel_conversation_messages(p_token_hash text, p_conv uuid)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_link public.hotel_dashboard_links;
  v_conv public.conversations;
  v_ct public.contacts;
begin
  select * into v_link from public.hotel_dashboard_links where token_hash = p_token_hash and revoked_at is null;
  if not found then raise exception 'invalid_link'; end if;
  select * into v_conv from public.conversations where id = p_conv and wa_number_id = v_link.wa_number_id;
  if not found then raise exception 'not_found'; end if;
  select * into v_ct from public.contacts where id = v_conv.contact_id;
  return jsonb_build_object(
    'id', v_conv.id,
    'name', coalesce(nullif(v_ct.display_name, ''), 'Гость'),
    'guest', '+' || left(v_ct.wa_id, 3) || ' ••• ' || right(v_ct.wa_id, 2),
    'status', case when v_conv.state = 'human_handling' then 'reception'
                   when v_conv.manager_needed_at is not null or v_conv.state = 'human_requested' then 'waiting' else 'ai' end,
    'messages', (select coalesce(jsonb_agg(jsonb_build_object(
                    'at', m.created_at, 'direction', m.direction, 'role', m.sender_role, 'type', m.message_type,
                    'body', coalesce(m.body, ''), 'status', m.status) order by m.created_at), '[]'::jsonb)
                 from (select * from public.messages x where x.conversation_id = v_conv.id and not x.is_placeholder order by x.created_at desc limit 300) m)
  );
end;
$$;

revoke all on function public.hotel_conversations(text, int) from public, anon, authenticated;
revoke all on function public.hotel_conversation_messages(text, uuid) from public, anon, authenticated;
grant execute on function public.hotel_conversations(text, int) to service_role;
grant execute on function public.hotel_conversation_messages(text, uuid) to service_role;
