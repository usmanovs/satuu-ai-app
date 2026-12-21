-- Inbox-only numbers (wa_numbers.ai_enabled = false) can't be switched back to AI per chat:
-- "Вернуть AI" on such a chat now fails with 'ai_disabled_for_number' instead of re-enabling the bot.
create or replace function public._conversation_ai_off()
returns trigger language plpgsql security definer set search_path to '' as $$
begin
  if not exists (select 1 from public.wa_numbers wn where wn.id = new.wa_number_id and not wn.ai_enabled) then
    return new;
  end if;
  if tg_op = 'INSERT' then
    new.state := 'human_handling';
    new.state_note := coalesce(new.state_note, 'Бот выключен для этого аккаунта');
  elsif new.state = 'ai_active' and old.state is distinct from 'ai_active' then
    raise exception 'ai_disabled_for_number';
  end if;
  return new;
end;
$$;

drop trigger if exists conversations_ai_off on public.conversations;
create trigger conversations_ai_off before insert or update of state on public.conversations
  for each row execute function public._conversation_ai_off();
