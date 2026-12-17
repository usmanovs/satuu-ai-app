-- Client dashboards (/jannat, /kupuev, /yrys): show customer photos in the chat.
-- hotel_conversation_messages now returns each message's id and whether it has a stored image (messages.media_path),
-- and keeps placeholder messages that have a stored file (before, a photo the bot could not read was hidden).
-- The picture itself is fetched with a short-lived signed link from the client-bot function (action "media").
create or replace function public.hotel_conversation_messages(p_token_hash text, p_conv uuid)
 returns jsonb
 language plpgsql
 security definer
 set search_path to ''
as $function$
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
    'can_reply', v_link.can_reply, 'window_open', (v_conv.last_inbound_at is not null and now() - v_conv.last_inbound_at < interval '24 hours'), 'state', v_conv.state, 'id', v_conv.id,
    'name', coalesce(nullif(v_ct.display_name, ''), 'Гость'),
    'guest', case when v_link.show_full_phone then '+' || v_ct.wa_id else '+' || left(v_ct.wa_id, 3) || ' ••• ' || right(v_ct.wa_id, 2) end,
    'status', case when v_conv.state = 'human_handling' then 'reception'
                   when v_conv.manager_needed_at is not null or v_conv.state = 'human_requested' then 'waiting' else 'ai' end,
    'messages', (select coalesce(jsonb_agg(jsonb_build_object(
                    'id', m.id, 'at', m.created_at, 'direction', m.direction, 'role', m.sender_role, 'type', m.message_type,
                    'body', coalesce(m.body, ''), 'status', m.status,
                    'image', (m.media_path is not null and coalesce(m.media_mime, '') like 'image/%')) order by m.created_at), '[]'::jsonb)
                 from (select * from public.messages x where x.conversation_id = v_conv.id and (not x.is_placeholder or x.media_path is not null)
                         and x.created_at >= coalesce(v_link.shows_from, '-infinity'::timestamptz) order by x.created_at desc limit 300) m)
  );
end;
$function$;
