-- A WhatsApp number can now sell a different product from the course.
--   * wa_numbers.product     'course' (default: every existing number) or 'salesbot' (the Satuu AI bot itself).
--   * wa_numbers.waba_id     the WhatsApp Business Account the number belongs to (templates and payment
--                            methods are per WABA, so it matters for follow-ups outside the 24 h window).
--   * wa_number_prompts      an optional FULL system prompt for one number. A separate table so the browser
--                            can never read it (no policies, no grants): only the Edge Functions do.
--   * businesses.auto_register_numbers   true (default) = today's behaviour: an unknown phone_number_id
--                            registers itself. false = unknown ids are refused (`unknown_phone_number`) and
--                            counted in unknown_number_events, so a stray or forged id cannot create a number.
--   * get_number_profile()   what n8n needs to pick the right persona for the number a customer wrote to.
--   * Course-only automations (first follow-up, second follow-up, onboarding sequence) skip numbers whose
--     product is not 'course'.
-- Backward compatible: defaults keep every existing number and behaviour exactly as before.
--
-- Rollback (manual): restore the three candidate functions and _resolve_number from migrations 12/13/16/24,
-- then drop function get_number_profile/log_unknown_number, tables wa_number_prompts/unknown_number_events,
-- column businesses.auto_register_numbers and columns wa_numbers.product/waba_id.

-- ---------------------------------------------------------------- numbers
alter table public.wa_numbers
  add column waba_id text,
  add column product text not null default 'course';

alter table public.wa_numbers
  add constraint wa_numbers_product_check check (product in ('course', 'salesbot')),
  add constraint wa_numbers_waba_check check (waba_id is null or waba_id ~ '^[0-9]{5,25}$');

create table public.wa_number_prompts (
  wa_number_id uuid primary key,
  business_id  uuid not null,
  prompt_text  text not null default '',
  updated_at   timestamptz not null default now(),
  updated_by   uuid references auth.users (id) on delete set null,
  foreign key (wa_number_id, business_id) references public.wa_numbers (id, business_id) on delete cascade
);
alter table public.wa_number_prompts enable row level security;
revoke all on public.wa_number_prompts from anon, authenticated;
grant all on public.wa_number_prompts to service_role;

-- ---------------------------------------------------------------- unknown ids
alter table public.businesses add column auto_register_numbers boolean not null default true;

create table public.unknown_number_events (
  id              uuid primary key default gen_random_uuid(),
  business_id     uuid not null references public.businesses (id) on delete cascade,
  phone_number_id text not null,
  first_seen_at   timestamptz not null default now(),
  last_seen_at    timestamptz not null default now(),
  hits            integer not null default 1,
  unique (business_id, phone_number_id)
);
alter table public.unknown_number_events enable row level security;
revoke all on public.unknown_number_events from anon, authenticated;
grant all on public.unknown_number_events to service_role;

-- Called by the Edge Function (its own transaction) after _resolve_number refused an unknown id.
create function public.log_unknown_number(p_business uuid, p_phone text)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_phone text := case when trim(coalesce(p_phone, '')) ~ '^[0-9]{5,25}$' then trim(p_phone) end;
begin
  if v_phone is null then return; end if;
  insert into public.unknown_number_events (business_id, phone_number_id)
  values (p_business, v_phone)
  on conflict (business_id, phone_number_id)
  do update set last_seen_at = now(), hits = public.unknown_number_events.hits + 1;
end;
$$;

-- Same as migration 12, plus the switch: with auto_register_numbers = false an unknown id is refused.
create or replace function public._resolve_number(p_business uuid, p_phone text)
returns public.wa_numbers
language plpgsql security definer set search_path = ''
as $$
declare
  v public.wa_numbers;
begin
  if p_phone is not null then
    select * into v from public.wa_numbers where business_id = p_business and phone_number_id = p_phone;
    if not found then
      if not coalesce((select b.auto_register_numbers from public.businesses b where b.id = p_business), true) then
        raise exception 'unknown_phone_number';
      end if;
      insert into public.wa_numbers (business_id, phone_number_id, label)
      values (p_business, p_phone, 'Номер …' || right(p_phone, 4))
      on conflict (business_id, phone_number_id) do nothing;
      select * into v from public.wa_numbers where business_id = p_business and phone_number_id = p_phone;
    end if;
  else
    select * into v from public.wa_numbers where business_id = p_business order by created_at limit 1;
    if not found then raise exception 'phone_number_required'; end if;
  end if;
  return v;
end;
$$;

-- ---------------------------------------------------------------- profile for n8n
-- prompt_text is null when the number has no prompt of its own (a 'course' number then keeps using the
-- business prompt from get_bot_prompt; a 'salesbot' number must have one).
create function public.get_number_profile(p_business uuid, p_phone text)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select coalesce(
    (select jsonb_build_object(
              'found', true,
              'label', n.label,
              'display_phone', n.display_phone,
              'waba_id', n.waba_id,
              'product', n.product,
              'active', n.active,
              'assistant_name', n.assistant_name,
              'assistant_profile', n.assistant_profile,
              'prompt_text', nullif(trim(coalesce(p.prompt_text, '')), ''))
       from public.wa_numbers n
       left join public.wa_number_prompts p on p.wa_number_id = n.id
      where n.business_id = p_business and n.phone_number_id = trim(coalesce(p_phone, ''))),
    jsonb_build_object('found', false));
$$;

revoke execute on function public.log_unknown_number(uuid, text) from public, anon, authenticated;
revoke execute on function public.get_number_profile(uuid, text) from public, anon, authenticated;
grant execute on function public.log_unknown_number(uuid, text) to service_role;
grant execute on function public.get_number_profile(uuid, text) to service_role;

-- ---------------------------------------------------------------- course-only automations
-- Bodies are the live definitions (checked 2026-12-03) with ONE added condition on wn.product.

create or replace function public.get_followup_candidates(p_business uuid, p_limit integer default 20)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_rows jsonb;
begin
  if extract(hour from (now() at time zone 'Asia/Bishkek')) not between 9 and 20 then
    return '[]'::jsonb;
  end if;

  select coalesce(jsonb_agg(r), '[]'::jsonb) into v_rows
  from (
    select cv.id as conversation_id, ct.wa_id, ct.display_name, wn.phone_number_id,
           cv.state_version, cv.lead_score,
           (select coalesce(jsonb_agg(jsonb_build_object('role', t.sender_role, 'text', t.body) order by t.message_timestamp), '[]'::jsonb)
              from (select sender_role, left(body, 400) as body, message_timestamp
                      from public.messages
                     where conversation_id = cv.id and not is_placeholder and status <> 'failed'
                     order by message_timestamp desc limit 8) t) as messages
      from public.conversations cv
      join public.contacts ct on ct.id = cv.contact_id
      left join public.wa_numbers wn on wn.id = cv.wa_number_id
     where cv.business_id = p_business
       and coalesce(wn.product, 'course') = 'course'
       and cv.state = 'ai_active'
       and cv.outcome is null
       and cv.followup_sent_at is null
       and coalesce(cv.lead_score, 0) >= 30
       and cv.last_inbound_at between now() - interval '23 hours' and now() - interval '16 hours'
       and (select m.sender_role from public.messages m
             where m.conversation_id = cv.id and not m.is_placeholder
             order by m.message_timestamp desc limit 1) = 'ai'
       and not exists (select 1 from public.messages m
                        where m.conversation_id = cv.id and m.direction = 'inbound'
                          and m.body ~* '(stop|стоп|не пишите|не беспокойте|не звоните|токтот)')
     order by cv.last_inbound_at
     limit greatest(1, least(coalesce(p_limit, 20), 50))
  ) r;

  return v_rows;
end;
$$;

create or replace function public.get_followup2_candidates(p_business uuid, p_limit integer default 10)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_rows jsonb;
begin
  if extract(hour from (now() at time zone 'Asia/Bishkek')) not between 10 and 18 then
    return '[]'::jsonb;
  end if;

  select coalesce(jsonb_agg(r), '[]'::jsonb) into v_rows
  from (
    select cv.id as conversation_id, ct.wa_id, ct.display_name, wn.phone_number_id, cv.state_version, cv.lead_score,
           (select left(m.body, 200) from public.messages m
             where m.conversation_id = cv.id and m.direction = 'inbound' and not m.is_placeholder
             order by m.message_timestamp desc limit 1) as last_text
      from public.conversations cv
      join public.contacts ct on ct.id = cv.contact_id
      left join public.wa_numbers wn on wn.id = cv.wa_number_id
     where cv.business_id = p_business
       and coalesce(wn.product, 'course') = 'course'
       and cv.state = 'ai_active'
       and cv.outcome is null
       and cv.followup2_sent_at is null
       and ct.wa_id not like '99900%'
       and coalesce(cv.lead_score, 0) >= 40
       and cv.last_inbound_at between now() - interval '7 days' and now() - interval '3 days'
       and not exists (select 1 from public.messages m
                        where m.conversation_id = cv.id and m.direction = 'inbound'
                          and m.body ~* '(stop|стоп|не пишите|не беспокойте|не звоните|токтот)')
       and not exists (select 1 from public.messages m
                        where m.conversation_id = cv.id and m.sender_role = 'manager')
     order by cv.last_inbound_at desc
     limit greatest(1, least(coalesce(p_limit, 10), 20))
  ) r;
  return v_rows;
end;
$$;

create or replace function public.get_onboarding_due_at(p_business uuid, p_limit integer, p_now timestamptz)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_now timestamptz := p_now;
  v_since constant timestamptz := timestamptz '2026-11-17 22:00:00+00';
  v_start constant timestamptz := timestamptz '2026-11-27 00:00:00+06';
  v_rem_from constant timestamptz := timestamptz '2026-11-26 10:00:00+06';
  v_rem_to constant timestamptz := timestamptz '2026-11-27 12:00:00+06';
  v_chk_from constant timestamptz := timestamptz '2026-12-04 10:00:00+06';
  v_chk_to constant timestamptz := timestamptz '2026-12-08 00:00:00+06';
  v_demo_from constant timestamptz := timestamptz '2026-12-12 10:00:00+06';
  v_demo_to constant timestamptz := timestamptz '2026-12-16 00:00:00+06';
  v_rows jsonb;
begin
  if extract(hour from (v_now at time zone 'Asia/Bishkek')) not between 8 and 20 then
    return '[]'::jsonb;
  end if;

  select coalesce(jsonb_agg(to_jsonb(r) - 'rank'), '[]'::jsonb) into v_rows
  from (
   select * from (
    select distinct on (x.conversation_id) x.*
    from (
      select cv.id as conversation_id, ct.wa_id, ct.display_name, wn.phone_number_id, cv.purchased_option, s.step, s.rank,
             (select left(m.body, 200) from public.messages m
               where m.conversation_id = cv.id and m.direction = 'inbound' and not m.is_placeholder
               order by m.message_timestamp desc limit 1) as last_text
        from public.conversations cv
        join public.contacts ct on ct.id = cv.contact_id
        left join public.wa_numbers wn on wn.id = cv.wa_number_id
        cross join (values ('welcome', 1), ('prep', 2), ('reminder', 3), ('checkin', 4), ('demo', 5)) as s(step, rank)
       where cv.business_id = p_business
         and coalesce(wn.product, 'course') = 'course'
         and cv.outcome = 'won' and cv.outcome_at >= v_since
         and ct.wa_id not like '99900%'
         and not exists (select 1 from public.onboarding_sends o where o.conversation_id = cv.id and o.step = s.step)
         and not exists (select 1 from public.messages m
                          where m.conversation_id = cv.id and m.direction = 'inbound'
                            and m.body ~* '(stop|стоп|не пишите|не беспокойте|не звоните|токтот)')
         and (
           s.step = 'welcome'
           or (
                not exists (select 1 from public.onboarding_sends o where o.conversation_id = cv.id and o.claimed_at > v_now - interval '12 hours')
                and exists (select 1 from public.onboarding_sends o where o.conversation_id = cv.id and o.step = 'welcome' and o.sent_at is not null)
                and (
                  (s.step = 'prep' and exists (select 1 from public.onboarding_sends o where o.conversation_id = cv.id and o.step = 'welcome' and o.sent_at <= v_now - interval '20 hours')
                       and v_now < v_start + interval '1 day')
                  or (s.step = 'reminder' and cv.purchased_option in ('live', 'mentorship') and v_now between v_rem_from and v_rem_to)
                  or (s.step = 'checkin' and v_now between v_chk_from and v_chk_to)
                  or (s.step = 'demo' and cv.purchased_option in ('live', 'mentorship') and v_now between v_demo_from and v_demo_to)
                )
              )
         )
    ) x
    order by x.conversation_id, x.rank
   ) d
   order by d.rank, d.conversation_id
   limit greatest(1, least(coalesce(p_limit, 10), 20))
  ) r;
  return v_rows;
end;
$$;
