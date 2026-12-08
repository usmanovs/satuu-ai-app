-- The hotel dashboard header shows which WhatsApp number the bot answers on.
-- Adds 'bot_number' (wa_numbers.display_phone) to the hotel_dashboard() result; nothing else changes.
do $do$
declare d text;
begin
  d := pg_get_functiondef('public.hotel_dashboard(text, int)'::regprocedure);
  if position('''bot_number''' in d) = 0 then
    if position('''hotel'', v_link.label,' in d) = 0 then raise exception 'hotel_dashboard changed: anchor not found'; end if;
    execute replace(d, '''hotel'', v_link.label,', '''hotel'', v_link.label, ''bot_number'', v_num.display_phone,');
  end if;
end
$do$;
