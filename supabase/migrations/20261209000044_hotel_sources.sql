-- "Sources" tab of the Jannat dashboard: files the team uploads and the bot can send to guests.
-- One row per file. `key` is the marker the bot writes ([[FILE:key]]); `when_to_send` is the instruction the bot reads.
-- Files live in the public storage bucket 'hotel-sources' (or, for the first four, on the dashboard site).
-- Only private links with can_reply may add / change / remove; every link may read.
insert into storage.buckets (id, name, public) values ('hotel-sources', 'hotel-sources', true) on conflict (id) do nothing;

create table if not exists public.hotel_sources (
  id uuid primary key default gen_random_uuid(),
  wa_number_id uuid not null references public.wa_numbers(id) on delete cascade,
  key text not null check (key ~ '^[a-z0-9_]{2,30}$'),
  title text not null check (char_length(title) between 1 and 80),
  when_to_send text not null default '' check (char_length(when_to_send) <= 400),
  kind text not null check (kind in ('image', 'document')),
  file_name text,
  url text not null check (url like 'https://%'),
  size_bytes integer,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (wa_number_id, key)
);
alter table public.hotel_sources enable row level security;
revoke all on public.hotel_sources from anon, authenticated;

-- the four files the bot could already send
insert into public.hotel_sources (wa_number_id, key, title, when_to_send, kind, file_name, url)
select n.id, v.key, v.title, v.w, v.kind, v.fname, 'https://satuu-inbox.vercel.app/jannat-files/' || v.f
from public.wa_numbers n,
  (values
    ('menu', 'Меню ресторана', 'Restaurant menu (PDF: food and soft drinks). Send when the guest asks for the menu or about the dishes and prices of the restaurant.', 'document', 'Меню Jannat Resort.pdf', 'menu.pdf'),
    ('massage', 'Прайс на массаж', 'Massage price list (picture). Send when the guest asks about massage or wellness procedures.', 'image', 'massage.jpg', 'massage.jpg'),
    ('spa', 'СПА-пакет Daily use', 'SPA day visit (Daily use) prices (picture). Send when the guest asks about a SPA day visit, or the pool and sauna prices.', 'image', 'spa.jpg', 'spa.jpg'),
    ('garmoniya', 'Акция «Гармония души»', 'Flyer of the package «Гармония души» (picture). Send when the guest asks about this package.', 'image', 'garmoniya.jpg', 'garmoniya.jpg')
  ) as v(key, title, w, kind, fname, f)
where n.workspace = 'jannat' and n.active
on conflict (wa_number_id, key) do nothing;

create or replace function public.hotel_sources_list(p_token_hash text)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_link public.hotel_dashboard_links;
begin
  select * into v_link from public.hotel_dashboard_links where token_hash = p_token_hash and revoked_at is null;
  if not found then raise exception 'invalid_link'; end if;
  return jsonb_build_object(
    'can_manage', v_link.can_reply,
    'sources', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'key', s.key, 'title', s.title, 'when_to_send', s.when_to_send,
                'kind', s.kind, 'file_name', s.file_name, 'url', s.url, 'size_bytes', s.size_bytes, 'active', s.active, 'created_at', s.created_at)
                order by s.created_at, s.key)
              from public.hotel_sources s where s.wa_number_id = v_link.wa_number_id), '[]'::jsonb));
end;
$$;

create or replace function public.hotel_source_add(p_token_hash text, p_key text, p_title text, p_when text, p_kind text, p_file_name text, p_url text, p_size integer)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_link public.hotel_dashboard_links;
  v_row public.hotel_sources;
begin
  select * into v_link from public.hotel_dashboard_links where token_hash = p_token_hash and revoked_at is null;
  if not found then raise exception 'invalid_link'; end if;
  if not v_link.can_reply then raise exception 'forbidden'; end if;
  if p_key !~ '^[a-z0-9_]{2,30}$' or char_length(trim(coalesce(p_title, ''))) not between 1 and 80
     or char_length(coalesce(p_when, '')) > 400 or p_kind not in ('image', 'document') or p_url not like 'https://%' then
    raise exception 'invalid_source';
  end if;
  insert into public.hotel_sources (wa_number_id, key, title, when_to_send, kind, file_name, url, size_bytes)
  values (v_link.wa_number_id, p_key, trim(p_title), trim(coalesce(p_when, '')), p_kind, p_file_name, p_url, p_size)
  returning * into v_row;
  return jsonb_build_object('id', v_row.id, 'key', v_row.key);
end;
$$;

create or replace function public.hotel_source_update(p_token_hash text, p_id uuid, p_title text, p_when text, p_active boolean)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_link public.hotel_dashboard_links;
begin
  select * into v_link from public.hotel_dashboard_links where token_hash = p_token_hash and revoked_at is null;
  if not found then raise exception 'invalid_link'; end if;
  if not v_link.can_reply then raise exception 'forbidden'; end if;
  if p_title is not null and char_length(trim(p_title)) not between 1 and 80 then raise exception 'invalid_source'; end if;
  if p_when is not null and char_length(p_when) > 400 then raise exception 'invalid_source'; end if;
  update public.hotel_sources
     set title = coalesce(trim(p_title), title), when_to_send = coalesce(trim(p_when), when_to_send), active = coalesce(p_active, active)
   where id = p_id and wa_number_id = v_link.wa_number_id;
  if not found then raise exception 'not_found'; end if;
  return jsonb_build_object('ok', true);
end;
$$;

create or replace function public.hotel_source_delete(p_token_hash text, p_id uuid)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_link public.hotel_dashboard_links;
  v_url text;
begin
  select * into v_link from public.hotel_dashboard_links where token_hash = p_token_hash and revoked_at is null;
  if not found then raise exception 'invalid_link'; end if;
  if not v_link.can_reply then raise exception 'forbidden'; end if;
  delete from public.hotel_sources where id = p_id and wa_number_id = v_link.wa_number_id returning url into v_url;
  if not found then raise exception 'not_found'; end if;
  return jsonb_build_object('ok', true, 'url', v_url);
end;
$$;

revoke all on function public.hotel_sources_list(text) from public, anon, authenticated;
revoke all on function public.hotel_source_add(text, text, text, text, text, text, text, integer) from public, anon, authenticated;
revoke all on function public.hotel_source_update(text, uuid, text, text, boolean) from public, anon, authenticated;
revoke all on function public.hotel_source_delete(text, uuid) from public, anon, authenticated;
grant execute on function public.hotel_sources_list(text) to service_role;
grant execute on function public.hotel_source_add(text, text, text, text, text, text, text, integer) to service_role;
grant execute on function public.hotel_source_update(text, uuid, text, text, boolean) to service_role;
grant execute on function public.hotel_source_delete(text, uuid) to service_role;
