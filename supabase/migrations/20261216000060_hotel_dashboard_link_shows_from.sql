-- A private dashboard link can start at a date: messages before shows_from are left out
-- (used when a WhatsApp number is reused for another business, e.g. the Kupuev Academy number was a hotel demo before).
alter table public.hotel_dashboard_links add column if not exists shows_from timestamptz;

do $mig$
declare
  d text;
  cut constant text := ' and m.created_at >= coalesce(v_link.shows_from, ''-infinity''::timestamptz)';
begin
  -- idempotent: each function is changed only if it does not use shows_from yet
  d := pg_get_functiondef('public.hotel_conversations(text,int)'::regprocedure);
  if position('shows_from' in d) = 0 then
  if position('m.conversation_id = c.id and not m.is_placeholder' in d) = 0 then raise exception 'hotel_conversations: pattern not found'; end if;
  d := replace(d, 'm.conversation_id = c.id and not m.is_placeholder', 'm.conversation_id = c.id and not m.is_placeholder' || cut);
  d := replace(d, 'm.conversation_id = c.id and m.direction = ''inbound'' and not m.is_placeholder', 'm.conversation_id = c.id and m.direction = ''inbound'' and not m.is_placeholder' || cut);
  execute d;
  end if;

  d := pg_get_functiondef('public.hotel_conversation_messages(text,uuid)'::regprocedure);
  if position('shows_from' in d) = 0 then
  if position('x.conversation_id = v_conv.id and not x.is_placeholder' in d) = 0 then raise exception 'hotel_conversation_messages: pattern not found'; end if;
  d := replace(d, 'x.conversation_id = v_conv.id and not x.is_placeholder', 'x.conversation_id = v_conv.id and not x.is_placeholder and x.created_at >= coalesce(v_link.shows_from, ''-infinity''::timestamptz)');
  execute d;
  end if;

  d := pg_get_functiondef('public.hotel_dashboard(text,int)'::regprocedure);
  if position('shows_from' in d) = 0 then
  if position(E'\n  with conv as (' in d) = 0 then raise exception 'hotel_dashboard: pattern not found'; end if;
  d := replace(d, E'\n  with conv as (', E'\n  v_since := greatest(v_since, coalesce(v_link.shows_from, v_since));\n\n  with conv as (');
  execute d;
  end if;
end
$mig$;
