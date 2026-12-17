-- Client numbers stay out of the Satuu inbox: allow workspace 'yrys' (Yrys Wear, +996 778 051 725).
-- The inbox shows only workspace 'satuu' (src/lib/botView.ts); hotel features only run for 'jannat';
-- bot-prompt treats any non-'jannat' number as 'satuu' for prompts, so the bot itself is unchanged.
alter table public.wa_numbers drop constraint if exists wa_numbers_workspace_check;
alter table public.wa_numbers add constraint wa_numbers_workspace_check check (workspace in ('satuu', 'jannat', 'yrys'));
update public.wa_numbers set workspace = 'yrys' where phone_number_id = '1247632768429443';
