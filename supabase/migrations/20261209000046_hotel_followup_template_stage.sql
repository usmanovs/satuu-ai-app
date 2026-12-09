-- Stage 3 of the hotel follow-up: guests who stayed quiet past WhatsApp's free 24 h window get ONE approved template
-- (hotel_followup_ru / _ky / _en). Picked only when stage 2 was really sent (an assistant message exists after it), the guest
-- has not answered (last message is ours), the chat is still with the AI, and the guest's last message is 25-72 h old.
alter table public.hotel_followups drop constraint if exists hotel_followups_stage_check;
alter table public.hotel_followups add constraint hotel_followups_stage_check check (stage in (1, 2, 3));

create or replace function public.hotel_followup_candidates(p_business uuid, p_limit integer default 10, p_test boolean default false)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_rows jsonb;
begin
  if not coalesce(p_test, false) and extract(hour from (now() at time zone 'Asia/Bishkek')) not between 9 and 20 then
    return '[]'::jsonb;
  end if;

  select coalesce(jsonb_agg(r), '[]'::jsonb) into v_rows
  from (
    select cv.id as conversation_id, ct.wa_id, ct.display_name, wn.phone_number_id, cv.state_version,
           case when exists (select 1 from public.hotel_followups f where f.conversation_id = cv.id and f.stage = 2) then 3
                when exists (select 1 from public.hotel_followups f where f.conversation_id = cv.id and f.stage = 1) then 2
                else 1 end as stage,
           (select coalesce(jsonb_agg(jsonb_build_object('role', t.sender_role, 'text', t.body) order by t.message_timestamp), '[]'::jsonb)
              from (select sender_role, left(body, 400) as body, message_timestamp
                      from public.messages
                     where conversation_id = cv.id and not is_placeholder and status <> 'failed'
                     order by message_timestamp desc limit 10) t) as messages
      from public.conversations cv
      join public.contacts ct on ct.id = cv.contact_id
      join public.wa_numbers wn on wn.id = cv.wa_number_id
      left join public.hotel_followups f1 on f1.conversation_id = cv.id and f1.stage = 1
      left join public.hotel_followups f2 on f2.conversation_id = cv.id and f2.stage = 2
      left join public.hotel_followups f3 on f3.conversation_id = cv.id and f3.stage = 3
     where cv.business_id = p_business
       and wn.workspace = 'jannat'
       and (case when coalesce(p_test, false) then ct.wa_id like '99900%' else ct.wa_id not like '99900%' end)
       and cv.state = 'ai_active'
       and cv.outcome is null
       and f3.conversation_id is null
       and (
            (f1.conversation_id is null
               and cv.last_inbound_at between now() - interval '20 hours' and now() - interval '3 hours')
         or (f1.conversation_id is not null and f2.conversation_id is null
               and cv.last_inbound_at between now() - interval '23 hours' and now() - interval '19 hours')
         or (f2.conversation_id is not null
               and cv.last_inbound_at between now() - interval '72 hours' and now() - interval '25 hours'
               and exists (select 1 from public.messages m where m.conversation_id = cv.id and m.sender_role = 'ai'
                            and m.message_timestamp >= f2.created_at))
       )
       and (select m.sender_role from public.messages m
             where m.conversation_id = cv.id and not m.is_placeholder
             order by m.message_timestamp desc limit 1) = 'ai'
       and not exists (select 1 from public.messages m
                        where m.conversation_id = cv.id and m.direction = 'inbound'
                          and m.body ~* '(stop|стоп|не пишите|не беспокойте|не звоните|токтот)')
     order by cv.last_inbound_at
     limit greatest(1, least(coalesce(p_limit, 10), 30))
  ) r;

  return v_rows;
end;
$$;

-- claim: stage 3 allowed too
create or replace function public.hotel_followup_claim(p_business uuid, p_conversation uuid, p_stage integer)
returns boolean
language plpgsql security definer set search_path = ''
as $$
declare
  v_n integer;
begin
  if p_stage not in (1, 2, 3) then return false; end if;
  if not exists (
    select 1 from public.conversations cv join public.wa_numbers wn on wn.id = cv.wa_number_id
     where cv.id = p_conversation and cv.business_id = p_business and wn.workspace = 'jannat') then
    return false;
  end if;
  insert into public.hotel_followups (conversation_id, stage) values (p_conversation, p_stage) on conflict do nothing;
  get diagnostics v_n = row_count;
  return v_n > 0;
end;
$$;
