-- The Jannat hotel demo number has its own dashboard: its unanswered chats must not raise the Satuu AI bot alert.
-- (Meta test numbers cannot message people outside the allowed list, so such chats stay "unanswered" by design.)
-- Same body as migration 33 plus one condition on wa_numbers.workspace.
create or replace function public.watchdog_unanswered(p_business uuid)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_count int;
begin
  select count(*) into v_count
  from public.conversations cv
  join public.contacts ct on ct.id = cv.contact_id
  where cv.business_id = p_business and cv.state = 'ai_active'
    and ct.wa_id not like '99900%'
    and not exists (select 1 from public.wa_numbers wn where wn.id = cv.wa_number_id and wn.workspace <> 'satuu')
    and not exists (
      select 1 from public.wa_numbers wn
      left join public.wa_number_prompts np on np.wa_number_id = wn.id
      where wn.id = cv.wa_number_id and wn.product = 'salesbot'
        and coalesce(trim(np.prompt_text), '') = ''
    )
    and exists (
      select 1 from public.messages m
       where m.conversation_id = cv.id and m.direction = 'inbound' and m.message_type = 'text'
         and not m.is_placeholder
         and m.created_at between now() - interval '2 hours' and now() - interval '5 minutes'
         and not exists (
           select 1 from public.messages o
            where o.conversation_id = cv.id and o.direction = 'outbound' and o.created_at > m.created_at));
  if v_count > 0 then
    perform public.record_bot_alert(p_business, 'unanswered', 'Бот не ответил клиентам',
      v_count || ' диалог(ов) без ответа более 5 минут. Проверьте n8n: кредиты AI, токен WhatsApp, ошибки.', 'watchdog', 'unanswered', null);
  end if;
  return jsonb_build_object('unanswered', v_count);
end;
$$;
