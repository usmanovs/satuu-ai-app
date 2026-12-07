-- Test mode: every dashboard link shows full guest numbers and may take over chats and reply.
-- Before real guests (mask numbers, read-only demo link):
--   update public.hotel_dashboard_links set show_full_phone = false, can_reply = false
--    where token_hash = encode(sha256(convert_to('d5144e2794d54aa2','utf8')),'hex');
alter table public.hotel_dashboard_links add column if not exists can_reply boolean not null default false;

do $do$
declare d text;
begin
  for d in
    select pg_get_functiondef(p.oid) from pg_proc p
    where p.pronamespace = 'public'::regnamespace and p.proname = 'hotel_conversation_messages'
  loop
    d := replace(d, '''id'', v_conv.id,',
      '''can_reply'', v_link.can_reply, ''window_open'', (v_conv.last_inbound_at is not null and now() - v_conv.last_inbound_at < interval ''24 hours''), ''state'', v_conv.state, ''id'', v_conv.id,');
    execute d;
  end loop;
end
$do$;

create or replace function public.hotel_set_state(p_token_hash text, p_conv uuid, p_action text)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_link public.hotel_dashboard_links;
  v_conv public.conversations;
  v_changed boolean := false;
begin
  select * into v_link from public.hotel_dashboard_links where token_hash = p_token_hash and revoked_at is null;
  if not found then raise exception 'invalid_link'; end if;
  if not v_link.can_reply then raise exception 'forbidden'; end if;
  select * into v_conv from public.conversations where id = p_conv and wa_number_id = v_link.wa_number_id for update;
  if not found then raise exception 'not_found'; end if;

  if p_action = 'takeover' then
    if v_conv.state <> 'human_handling' then
      update public.conversations
         set state = 'human_handling', state_version = state_version + 1, state_updated_at = now(),
             state_updated_by = null, state_note = null, manager_last_read_at = now()
       where id = v_conv.id returning * into v_conv;
      v_changed := true;
    end if;
  elsif p_action = 'resume' then
    if v_conv.state <> 'ai_active' then
      update public.conversations
         set state = 'ai_active', state_version = state_version + 1, state_updated_at = now(),
             state_updated_by = null, state_note = null
       where id = v_conv.id returning * into v_conv;
      v_changed := true;
    end if;
  else
    raise exception 'invalid_action';
  end if;
  return jsonb_build_object('changed', v_changed, 'state', v_conv.state);
end;
$$;

create or replace function public.hotel_create_reply(p_token_hash text, p_conv uuid, p_key text, p_text text)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_link public.hotel_dashboard_links;
  v_conv public.conversations;
  v_res jsonb;
begin
  select * into v_link from public.hotel_dashboard_links where token_hash = p_token_hash and revoked_at is null;
  if not found then raise exception 'invalid_link'; end if;
  if not v_link.can_reply then raise exception 'forbidden'; end if;
  select * into v_conv from public.conversations where id = p_conv and wa_number_id = v_link.wa_number_id;
  if not found then raise exception 'not_found'; end if;
  v_res := public.create_human_message(v_conv.business_id, p_conv, null::uuid, p_key, p_text, false, null);
  return v_res || jsonb_build_object('business_id', v_conv.business_id);
end;
$$;

revoke all on function public.hotel_set_state(text, uuid, text) from public, anon, authenticated;
revoke all on function public.hotel_create_reply(text, uuid, text, text) from public, anon, authenticated;
grant execute on function public.hotel_set_state(text, uuid, text) to service_role;
grant execute on function public.hotel_create_reply(text, uuid, text, text) to service_role;
