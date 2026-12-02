-- Bot settings that an account manager edits for each client business.
--   bot_settings      one row per business: the structured settings, the text the bot reads (prompt_text),
--                     a version counter and the monthly change limit that comes with the plan.
--   bot_settings_log  one row per saved change: who, when, what changed (short summary) and the full
--                     snapshot, so any earlier version can be restored.
-- Only the business's owner and directors may read or change them (an account manager is a director of the
-- client's business). Managers (salespeople) see nothing. Writes go through save_bot_settings only.

create table public.bot_settings (
  business_id          uuid primary key references public.businesses (id) on delete cascade,
  settings             jsonb not null default '{}'::jsonb,
  prompt_text          text not null default '',
  monthly_change_limit integer not null default 2 check (monthly_change_limit between 0 and 100),
  version              integer not null default 0,
  updated_at           timestamptz not null default now(),
  updated_by           uuid references auth.users (id) on delete set null
);

create table public.bot_settings_log (
  id              uuid primary key default gen_random_uuid(),
  business_id     uuid not null references public.businesses (id) on delete cascade,
  version         integer not null,
  changed_at      timestamptz not null default now(),
  changed_by      uuid references auth.users (id) on delete set null,
  changed_by_name text,
  summary         text not null,
  settings        jsonb not null,
  unique (business_id, version)
);
create index bot_settings_log_business_idx on public.bot_settings_log (business_id, changed_at desc);

alter table public.bot_settings enable row level security;
alter table public.bot_settings_log enable row level security;
revoke all on public.bot_settings from anon, authenticated;
revoke all on public.bot_settings_log from anon, authenticated;
-- no direct table access for browsers: everything goes through the functions below

-- ---------------------------------------------------------------- helpers
create function public.bot_settings_admin(p_business uuid)
returns text
language plpgsql stable security definer set search_path = ''
as $$
declare v_role text := public.member_role(p_business, (select auth.uid()));
begin
  if v_role is null or v_role not in ('owner', 'director') then raise exception 'forbidden'; end if;
  return v_role;
end;
$$;
revoke execute on function public.bot_settings_admin(uuid) from public, anon, authenticated;

-- how many changes were saved this calendar month (Bishkek time)
create function public.bot_changes_this_month(p_business uuid)
returns integer
language sql stable security definer set search_path = ''
as $$
  select count(*)::int from public.bot_settings_log l
  where l.business_id = p_business
    and l.changed_at >= (date_trunc('month', now() at time zone 'Asia/Bishkek') at time zone 'Asia/Bishkek');
$$;
revoke execute on function public.bot_changes_this_month(uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------- read
create function public.get_bot_settings(p_business uuid)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare v public.bot_settings; v_role text;
begin
  v_role := public.bot_settings_admin(p_business);
  select * into v from public.bot_settings where business_id = p_business;
  return jsonb_build_object(
    'role', v_role,
    'settings', coalesce(v.settings, '{}'::jsonb),
    'prompt_text', coalesce(v.prompt_text, ''),
    'version', coalesce(v.version, 0),
    'monthly_change_limit', coalesce(v.monthly_change_limit, 2),
    'updated_at', v.updated_at,
    'changes_this_month', public.bot_changes_this_month(p_business)
  );
end;
$$;
revoke execute on function public.get_bot_settings(uuid) from public, anon;
grant execute on function public.get_bot_settings(uuid) to authenticated;

create function public.list_bot_settings_log(p_business uuid, p_limit integer default 30)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
begin
  perform public.bot_settings_admin(p_business);
  return coalesce((
    select jsonb_agg(to_jsonb(t) order by t.version desc) from (
      select l.version, l.changed_at, l.changed_by_name, l.summary, l.settings
      from public.bot_settings_log l
      where l.business_id = p_business
      order by l.version desc
      limit greatest(1, least(coalesce(p_limit, 30), 100))
    ) t
  ), '[]'::jsonb);
end;
$$;
revoke execute on function public.list_bot_settings_log(uuid, integer) from public, anon;
grant execute on function public.list_bot_settings_log(uuid, integer) to authenticated;

-- ---------------------------------------------------------------- write
-- p_base_version is the version the editor started from; a different saved version means someone else
-- saved in between, and the caller must reload (raises 'conflict').
create function public.save_bot_settings(
  p_business uuid, p_settings jsonb, p_prompt_text text, p_summary text, p_base_version integer)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_user uuid := (select auth.uid());
  v_row public.bot_settings;
  v_name text;
  v_summary text := btrim(coalesce(p_summary, ''));
begin
  perform public.bot_settings_admin(p_business);
  if v_summary = '' or length(v_summary) > 300 then raise exception 'summary_required'; end if;
  if jsonb_typeof(p_settings) is distinct from 'object' then raise exception 'bad_settings'; end if;
  if length(coalesce(p_prompt_text, '')) > 30000 or length(p_settings::text) > 100000 then raise exception 'too_large'; end if;

  insert into public.bot_settings (business_id) values (p_business) on conflict do nothing;
  select * into v_row from public.bot_settings where business_id = p_business for update;
  if v_row.version is distinct from coalesce(p_base_version, 0) then raise exception 'conflict'; end if;

  select coalesce(nullif(btrim(m.display_name), ''), m.email) into v_name
  from public.business_memberships m where m.business_id = p_business and m.user_id = v_user;

  update public.bot_settings
     set settings = p_settings, prompt_text = coalesce(p_prompt_text, ''), version = v_row.version + 1,
         updated_at = now(), updated_by = v_user
   where business_id = p_business;

  insert into public.bot_settings_log (business_id, version, changed_by, changed_by_name, summary, settings)
  values (p_business, v_row.version + 1, v_user, v_name, v_summary, p_settings);

  return public.get_bot_settings(p_business);
end;
$$;
revoke execute on function public.save_bot_settings(uuid, jsonb, text, text, integer) from public, anon;
grant execute on function public.save_bot_settings(uuid, jsonb, text, text, integer) to authenticated;

-- owner only: the number of changes per month that the client's plan includes (Standard 2, Premium 4)
create function public.set_bot_change_limit(p_business uuid, p_limit integer)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
begin
  if public.bot_settings_admin(p_business) <> 'owner' then raise exception 'forbidden'; end if;
  if p_limit is null or p_limit < 0 or p_limit > 100 then raise exception 'bad_limit'; end if;
  insert into public.bot_settings (business_id, monthly_change_limit) values (p_business, p_limit)
  on conflict (business_id) do update set monthly_change_limit = excluded.monthly_change_limit;
  return public.get_bot_settings(p_business);
end;
$$;
revoke execute on function public.set_bot_change_limit(uuid, integer) from public, anon;
grant execute on function public.set_bot_change_limit(uuid, integer) to authenticated;

-- ---------------------------------------------------------------- for the bot (n8n, service role only)
create function public.get_bot_prompt(p_business uuid)
returns text
language sql stable security definer set search_path = ''
as $$
  select coalesce((select prompt_text from public.bot_settings where business_id = p_business), '');
$$;
revoke execute on function public.get_bot_prompt(uuid) from public, anon, authenticated;
grant execute on function public.get_bot_prompt(uuid) to service_role;
