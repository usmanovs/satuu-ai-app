-- Small server-only secrets that edge functions read with the service role (never browsers).
--   client_bot_proxy_secret  shared with n8n workflow 12 "Client Bot AI (OpenAI proxy)" (header x-proxy-secret)
-- Values are set directly in the database, not in migrations.
create table if not exists public.app_secrets (name text primary key, value text not null, updated_at timestamptz not null default now());
alter table public.app_secrets enable row level security;
revoke all on public.app_secrets from anon, authenticated;
