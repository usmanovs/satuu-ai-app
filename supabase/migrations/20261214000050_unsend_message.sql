-- Customer unsent a message: keep the row, remove its content.
create or replace function public.unsend_message(p_business uuid, p_provider_message_id text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare m public.messages%rowtype;
begin
  select * into m from public.messages
   where business_id = p_business and provider_message_id = p_provider_message_id for update;
  if not found then return jsonb_build_object('matched', false); end if;
  update public.messages
     set body = 'Message unsent', message_type = 'text', is_placeholder = true,
         media_path = null, media_mime = null, media_name = null, media_size = null
   where id = m.id;
  update public.conversations
     set last_message_preview = 'Message unsent'
   where id = m.conversation_id and business_id = p_business and last_message_at <= m.message_timestamp;
  return jsonb_build_object('matched', true, 'media_path', m.media_path);
end $$;
revoke all on function public.unsend_message(uuid, text) from public, anon, authenticated;
grant execute on function public.unsend_message(uuid, text) to service_role;
