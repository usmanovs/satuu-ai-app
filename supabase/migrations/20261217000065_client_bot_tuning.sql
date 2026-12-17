-- Clients tune their own bot from their private dashboard link (first client: YRYS WEAR, /yrys -> tab «Бот»).
--   hotel_dashboard_links.can_tune   the link may read and change the number's prompt (wa_number_prompts.prompt_text)
--   wa_number_prompt_history         every saved version, so any earlier one can be restored
-- Browsers never touch these tables: the `client-bot` edge function checks the link hash and writes with the service role.
alter table public.hotel_dashboard_links add column if not exists can_tune boolean not null default false;

create table if not exists public.wa_number_prompt_history (
  id            uuid primary key default gen_random_uuid(),
  wa_number_id  uuid not null references public.wa_numbers (id) on delete cascade,
  prompt_text   text not null,
  summary       text not null default '',
  author        text not null default '',
  source        text not null default 'dashboard' check (source in ('dashboard', 'admin', 'restore', 'initial')),
  created_at    timestamptz not null default now()
);
create index if not exists wa_number_prompt_history_num_idx on public.wa_number_prompt_history (wa_number_id, created_at desc);
alter table public.wa_number_prompt_history enable row level security;
revoke all on public.wa_number_prompt_history from anon, authenticated;

-- YRYS WEAR's link may tune its bot
update public.hotel_dashboard_links set can_tune = true
where label = 'YRYS WEAR' and revoked_at is null
  and wa_number_id = (select id from public.wa_numbers where phone_number_id = '1247632768429443');

-- the version that is live now becomes the first history entry of every tunable number
insert into public.wa_number_prompt_history (wa_number_id, prompt_text, summary, author, source)
select p.wa_number_id, p.prompt_text, 'Исходная версия', 'Satuu AI', 'initial'
from public.wa_number_prompts p
where exists (select 1 from public.hotel_dashboard_links l where l.wa_number_id = p.wa_number_id and l.can_tune and l.revoked_at is null)
  and not exists (select 1 from public.wa_number_prompt_history h where h.wa_number_id = p.wa_number_id);

