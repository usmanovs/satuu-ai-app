-- Read-only management dashboard for ONE WhatsApp number (the Jannat hotel demo).
-- Access is a private link: only the SHA-256 hash of the secret is stored. The link shows aggregates and a short list of
-- requests handed to reception (masked phone numbers). It can be revoked by setting revoked_at.
create table if not exists public.hotel_dashboard_links (
  id uuid primary key default gen_random_uuid(),
  wa_number_id uuid not null references public.wa_numbers(id) on delete cascade,
  label text not null,
  token_hash text not null unique,
  created_at timestamptz not null default now(),
  revoked_at timestamptz
);
alter table public.hotel_dashboard_links enable row level security;
revoke all on public.hotel_dashboard_links from anon, authenticated;

create or replace function public.hotel_dashboard(p_token_hash text, p_days int default 30)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_link public.hotel_dashboard_links;
  v_num public.wa_numbers;
  v_days int := least(greatest(coalesce(p_days, 30), 1), 90);
  v_since timestamptz;
  v_tz constant text := 'Asia/Bishkek';
  v_out jsonb;
begin
  select * into v_link from public.hotel_dashboard_links where token_hash = p_token_hash and revoked_at is null;
  if not found then raise exception 'invalid_link'; end if;
  select * into v_num from public.wa_numbers where id = v_link.wa_number_id;
  v_since := date_trunc('day', now() at time zone v_tz) at time zone v_tz - make_interval(days => v_days - 1);

  with conv as (
    select c.id, c.state, c.manager_needed_at, c.manager_needed_reason, c.contact_id, c.last_inbound_at
    from public.conversations c
    where c.wa_number_id = v_num.id
  ),
  inb as (
    select m.id, m.conversation_id, m.created_at, coalesce(m.body, '') as body,
           (m.created_at at time zone v_tz)::date as local_day,
           extract(hour from (m.created_at at time zone v_tz))::int as local_hour
    from public.messages m
    join conv on conv.id = m.conversation_id
    join public.contacts ct on ct.id = conv.contact_id
    where m.direction = 'inbound' and not m.is_placeholder and m.created_at >= v_since
      and ct.wa_id not like '99900%'
  ),
  resp as (
    select i.id, extract(epoch from (min(o.created_at) - i.created_at)) as secs
    from inb i
    join public.messages o on o.conversation_id = i.conversation_id and o.direction = 'outbound'
      and o.sender_role = 'ai' and o.created_at > i.created_at
    group by i.id, i.created_at
  ),
  days as (
    select d::date as day from generate_series((v_since at time zone v_tz)::date, (now() at time zone v_tz)::date, interval '1 day') d
  ),
  topics(key, label, re) as (values
    ('booking',    'Бронирование и наличие',     '(брон|book|reserv|свободн|наличи|заброн|даты проживан|номер на)'),
    ('price',      'Цены и стоимость',            '(сколько|цен[аы]|стоим|price|how much|cost|канча|баасы|тариф)'),
    ('checkin',    'Заезд, выезд, время',        '(заезд|выезд|заселен|check.?in|check.?out|во сколько|время)'),
    ('spa',        'SPA, бассейн, сауна',         '(spa|спа|бассейн|сауна|хаммам|массаж|тренажёр|тренажер|pool|sauna)'),
    ('food',       'Ресторан и завтрак',          '(ресторан|завтрак|ужин|обед|кафе|меню|еда|питани|breakfast|restaurant|dinner)'),
    ('transfer',   'Трансфер и дорога',           '(трансфер|аэропорт|манас|transfer|airport|manas|добрат|адрес|где |location|address)'),
    ('cancel',     'Отмена, возврат, перенос',    '(отмен|возврат|перенос|перенес|cancel|refund|reschedul)'),
    ('rooms',      'Номера и удобства',           '(номера|номеров|room|люкс|стандарт|семейн|президент|wi.?fi|удобств|кроват)'),
    ('events',     'Банкеты и мероприятия',       '(банкет|свадьб|корпоратив|мероприят|event|wedding|юрт)')
  )
  select jsonb_build_object(
    'hotel', v_link.label,
    'period_days', v_days,
    'generated_at', now(),
    'timezone', v_tz,
    'totals', jsonb_build_object(
      'inquiries', (select count(*) from inb),
      'conversations', (select count(distinct conversation_id) from inb),
      'handoffs', (select count(*) from conv where (manager_needed_at is not null or state <> 'ai_active')
                     and exists (select 1 from inb where inb.conversation_id = conv.id)),
      'night_inquiries', (select count(*) from inb where local_hour < 8)
    ),
    'by_day', (select coalesce(jsonb_agg(jsonb_build_object('day', d.day, 'inquiries', coalesce(x.n, 0), 'conversations', coalesce(x.c, 0)) order by d.day), '[]'::jsonb)
               from days d left join (select local_day, count(*) n, count(distinct conversation_id) c from inb group by 1) x on x.local_day = d.day),
    'by_hour', (select coalesce(jsonb_agg(jsonb_build_object('hour', h, 'inquiries', coalesce(x.n, 0)) order by h), '[]'::jsonb)
                from generate_series(0, 23) h left join (select local_hour, count(*) n from inb group by 1) x on x.local_hour = h),
    'topics', (select coalesce(jsonb_agg(jsonb_build_object('key', t.key, 'label', t.label, 'count', t.n) order by t.n desc), '[]'::jsonb)
               from (select tp.key, tp.label, (select count(*) from inb where lower(inb.body) ~ tp.re) as n from topics tp) t where t.n > 0),
    'languages', (select jsonb_build_object(
        'kyrgyz', count(*) filter (where body ~ '[үөңҮӨҢ]'),
        'russian', count(*) filter (where body ~ '[а-яА-ЯёЁ]' and body !~ '[үөңҮӨҢ]'),
        'english', count(*) filter (where body !~ '[а-яА-ЯёЁүөңҮӨҢ]' and body ~ '[A-Za-z]')) from inb),
    'response', (select jsonb_build_object(
        'answered', count(*),
        'median_seconds', coalesce(round((percentile_cont(0.5) within group (order by secs))::numeric, 0), 0),
        'p90_seconds', coalesce(round((percentile_cont(0.9) within group (order by secs))::numeric, 0), 0),
        'under_60_pct', case when count(*) = 0 then 0 else round(100.0 * count(*) filter (where secs <= 60) / count(*), 0) end) from resp),
    'requests', (select coalesce(jsonb_agg(r order by r.at desc), '[]'::jsonb) from (
        select cv.manager_needed_at as at_flag,
               coalesce(cv.manager_needed_at, cv.last_inbound_at) as at,
               '+' || left(ct.wa_id, 3) || ' ••• ' || right(ct.wa_id, 2) as guest,
               coalesce(nullif(ct.display_name, ''), 'Гость') as name,
               case when cv.state = 'human_handling' then 'Ведёт ресепшн' when cv.manager_needed_at is not null then 'Ждёт ресепшн' else 'Просит человека' end as status,
               left(coalesce((select i.body from inb i where i.conversation_id = cv.id order by i.created_at desc limit 1), ''), 160) as last_message,
               cv.manager_needed_reason as reason
        from conv cv join public.contacts ct on ct.id = cv.contact_id
        where (cv.manager_needed_at is not null or cv.state <> 'ai_active')
          and exists (select 1 from inb where inb.conversation_id = cv.id)
        order by coalesce(cv.manager_needed_at, cv.last_inbound_at) desc limit 12) r)
  ) into v_out;
  return v_out;
end;
$$;

revoke all on function public.hotel_dashboard(text, int) from public, anon, authenticated;
grant execute on function public.hotel_dashboard(text, int) to service_role;
