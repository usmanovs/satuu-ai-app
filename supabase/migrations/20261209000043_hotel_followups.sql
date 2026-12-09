-- Follow-ups for hotel guests (Jannat workspace) who asked about the hotel but have not booked.
-- Separate from the course bot's follow-ups (those only look at 'course' numbers and are not touched).
--   stage 1: the guest's last message is 3-20 h old and the last message in the chat is the assistant's
--   stage 2: stage 1 was sent, the guest has not answered, and the last guest message is 19-23 h old (inside WhatsApp's free 24 h window)
-- A chat is only picked while the AI is in charge (not handed to reception) and has no outcome. One row per stage in
-- hotel_followups makes sure a stage is never sent twice. 09:00-20:59 Bishkek time only (p_test = true skips the hours
-- check and looks ONLY at fake 99900... test chats; real runs never look at them).
create table if not exists public.hotel_followups (
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  stage smallint not null check (stage in (1, 2)),
  created_at timestamptz not null default now(),
  primary key (conversation_id, stage)
);
alter table public.hotel_followups enable row level security;
revoke all on public.hotel_followups from anon, authenticated;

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
           case when exists (select 1 from public.hotel_followups f where f.conversation_id = cv.id and f.stage = 1) then 2 else 1 end as stage,
           (select coalesce(jsonb_agg(jsonb_build_object('role', t.sender_role, 'text', t.body) order by t.message_timestamp), '[]'::jsonb)
              from (select sender_role, left(body, 400) as body, message_timestamp
                      from public.messages
                     where conversation_id = cv.id and not is_placeholder and status <> 'failed'
                     order by message_timestamp desc limit 10) t) as messages
      from public.conversations cv
      join public.contacts ct on ct.id = cv.contact_id
      join public.wa_numbers wn on wn.id = cv.wa_number_id
     where cv.business_id = p_business
       and wn.workspace = 'jannat'
       and (case when coalesce(p_test, false) then ct.wa_id like '99900%' else ct.wa_id not like '99900%' end)
       and cv.state = 'ai_active'
       and cv.outcome is null
       and not exists (select 1 from public.hotel_followups f where f.conversation_id = cv.id and f.stage = 2)
       and (
            (not exists (select 1 from public.hotel_followups f where f.conversation_id = cv.id and f.stage = 1)
               and cv.last_inbound_at between now() - interval '20 hours' and now() - interval '3 hours')
         or (exists (select 1 from public.hotel_followups f where f.conversation_id = cv.id and f.stage = 1)
               and cv.last_inbound_at between now() - interval '23 hours' and now() - interval '19 hours')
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

-- Claims a stage for a chat exactly once. Returns true when this call got it.
create or replace function public.hotel_followup_claim(p_business uuid, p_conversation uuid, p_stage integer)
returns boolean
language plpgsql security definer set search_path = ''
as $$
declare
  v_n integer;
begin
  if p_stage not in (1, 2) then return false; end if;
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

revoke execute on function public.hotel_followup_candidates(uuid, integer, boolean) from public, anon, authenticated;
revoke execute on function public.hotel_followup_claim(uuid, uuid, integer) from public, anon, authenticated;
grant execute on function public.hotel_followup_candidates(uuid, integer, boolean) to service_role;
grant execute on function public.hotel_followup_claim(uuid, uuid, integer) to service_role;
