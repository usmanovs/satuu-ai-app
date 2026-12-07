-- Keeps the Satuu AI inbox and the Jannat hotel dashboard apart.
-- wa_numbers.workspace says which dashboard a number's chats belong to: 'satuu' (the inbox, default for every
-- existing number) or 'jannat' (the hotel dashboard only). It changes no bot behaviour: 'product' still drives the prompt.
alter table public.wa_numbers add column if not exists workspace text not null default 'satuu';
alter table public.wa_numbers drop constraint if exists wa_numbers_workspace_check;
alter table public.wa_numbers add constraint wa_numbers_workspace_check check (workspace in ('satuu', 'jannat'));
update public.wa_numbers set workspace = 'jannat' where phone_number_id = '1406107709249840';
