-- A number can be inbox-only: its chats are saved and shown, but the bot never answers them.
-- New chats on such a number start in 'human_handling', so the bot, follow-ups and the
-- "unanswered" watchdog leave them alone. Used for Instagram @seyitbek while Instagram restricts it.
alter table public.wa_numbers add column if not exists ai_enabled boolean not null default true;

create or replace function public._conversation_ai_off()
returns trigger language plpgsql security definer set search_path to '' as $$
begin
  if exists (select 1 from public.wa_numbers wn where wn.id = new.wa_number_id and not wn.ai_enabled) then
    new.state := 'human_handling';
    new.state_note := coalesce(new.state_note, 'Бот выключен для этого аккаунта');
  end if;
  return new;
end;
$$;

drop trigger if exists conversations_ai_off on public.conversations;
create trigger conversations_ai_off before insert on public.conversations
  for each row execute function public._conversation_ai_off();

update public.wa_numbers set ai_enabled = false where phone_number_id = '17841401033472268'; -- Instagram @seyitbek

update public.conversations cv
   set state = 'human_handling', state_version = cv.state_version + 1, state_updated_at = now(),
       state_note = 'Бот выключен для этого аккаунта'
  from public.wa_numbers wn
 where wn.id = cv.wa_number_id and not wn.ai_enabled and cv.state = 'ai_active';
