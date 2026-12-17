-- A lead is "hot" only at a score of 80+, the same line the inbox fire badge, the analytics hint
-- ("Оценка AI 80 и выше") and the one-time hot alert already use. Until now the label switched to hot
-- at 70, so chats where a customer only asked a question were shown as hot.
create or replace function public.record_lead_score(p_business uuid, p_wa_id text, p_score int, p_reason text, p_phone_number_id text default null)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_conv uuid;
  v_score int := greatest(0, least(coalesce(p_score, 0), 100));
  v_label text;
  v_phone text := case when trim(coalesce(p_phone_number_id, '')) ~ '^[0-9]{5,25}$' then trim(p_phone_number_id) end;
  v_alert boolean := false;
  v_row public.conversations;
  v_name text;
  v_number text;
begin
  v_label := case when v_score >= 80 then 'hot' when v_score >= 40 then 'warm' else 'cold' end;
  v_conv := public._conversation_for(p_business, p_wa_id, v_phone);
  if v_conv is null then raise exception 'not_found'; end if;
  perform 1 from public.conversations where id = v_conv for update;

  update public.conversations
     set lead_score = v_score, lead_label = v_label,
         lead_reason = nullif(left(trim(coalesce(p_reason, '')), 200), ''),
         lead_scored_at = now()
   where id = v_conv
  returning * into v_row;

  if v_score >= 80 and v_row.hot_alerted_at is null and v_row.outcome is null then
    update public.conversations set hot_alerted_at = now() where id = v_conv;
    v_alert := true;
  end if;

  select ct.display_name into v_name
    from public.contacts ct where ct.id = v_row.contact_id;
  select coalesce(wn.label, wn.display_phone) into v_number
    from public.wa_numbers wn where wn.id = v_row.wa_number_id;

  return jsonb_build_object(
    'conversation_id', v_conv, 'lead_score', v_score, 'lead_label', v_label,
    'alert', v_alert, 'reason', v_row.lead_reason, 'display_name', v_name, 'number_label', v_number);
end;
$$;

-- Relabel chats already scored 70-79 (the score itself is kept).
update public.conversations
   set lead_label = 'warm'
 where lead_label = 'hot' and lead_score < 80;
