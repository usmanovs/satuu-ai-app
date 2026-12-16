-- School dashboards (hotel_dashboard_links.kind = 'school', Kupuev Academy): the list of enrollees.
-- The bot collects the waiting-list form in the chat and sends one summary with fixed "Label: value" lines
-- (labels set in the number's prompt). This reads the latest such summary per conversation.
create or replace function public.enroll_field(p_body text, p_label text)
returns text language sql immutable set search_path to '' as $f$
  select nullif(btrim((regexp_match(p_body, '(?n)^[\s\-•*_]*' || p_label || '[\s*_]*:[\s*_]*(.*?)[\s*_]*$'))[1]), '')
$f$;

create or replace function public.hotel_enrollees(p_token_hash text)
returns jsonb language plpgsql security definer set search_path to '' as $function$
declare
  v_link public.hotel_dashboard_links;
  v_out jsonb;
begin
  select * into v_link from public.hotel_dashboard_links where token_hash = p_token_hash and revoked_at is null;
  if not found then raise exception 'invalid_link'; end if;
  if v_link.kind <> 'school' then return '[]'::jsonb; end if;
  select coalesce(jsonb_agg(r order by r.summary_at desc), '[]'::jsonb) into v_out from (
    select c.id as conversation_id,
           coalesce(nullif(ct.display_name, ''), 'Гость') as name,
           case when v_link.show_full_phone then '+' || ct.wa_id else '+' || left(ct.wa_id, 3) || ' ••• ' || right(ct.wa_id, 2) end as phone,
           s.created_at as summary_at,
           case when c.manager_needed_at >= s.created_at or c.state = 'human_handling' then 'confirmed' else 'awaiting' end as status,
           public.enroll_field(s.body, 'Ребёнок') as child,
           public.enroll_field(s.body, 'Дата рождения') as birth_date,
           public.enroll_field(s.body, 'Окончил класс') as grade_completed,
           public.enroll_field(s.body, 'Поступает в класс') as grade_applying,
           public.enroll_field(s.body, 'Школа / сад') as school,
           public.enroll_field(s.body, 'Мама') as mother,
           public.enroll_field(s.body, 'Работа мамы') as mother_work,
           public.enroll_field(s.body, 'WhatsApp мамы') as mother_phone,
           public.enroll_field(s.body, 'Папа') as father,
           public.enroll_field(s.body, 'Работа папы') as father_work,
           public.enroll_field(s.body, 'WhatsApp папы') as father_phone,
           public.enroll_field(s.body, 'Здоровье') as health,
           public.enroll_field(s.body, 'Откуда узнали') as source
    from public.conversations c
    join public.contacts ct on ct.id = c.contact_id
    cross join lateral (
      select m.created_at, m.body from public.messages m
      where m.conversation_id = c.id and m.direction = 'outbound' and not m.is_placeholder
        and m.created_at >= coalesce(v_link.shows_from, '-infinity'::timestamptz)
        and m.body ~ 'Ребёнок[\s*_]*:' and m.body ~ 'Дата рождения[\s*_]*:'
      order by m.created_at desc limit 1) s
    where c.wa_number_id = v_link.wa_number_id and ct.wa_id not like '99900%'
  ) r;
  return v_out;
end;
$function$;

revoke all on function public.hotel_enrollees(text) from public, anon, authenticated;
grant execute on function public.hotel_enrollees(text) to service_role;
