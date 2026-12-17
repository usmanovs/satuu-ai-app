-- Analytics (Аналитика) is open to every active team member, not only the owner (2026-12-17).
-- The funnel and the weekly sales reports cover the whole business; per-person stats stay scoped by team_stats.
create or replace function public.funnel_stats(p_days integer default 30)
returns jsonb language plpgsql security definer set search_path to '' as $function$
declare
  v_biz uuid;
  v_days int := greatest(1, least(coalesce(p_days, 30), 365));
begin
  select business_id into v_biz from public.business_memberships
   where user_id = auth.uid() and active order by created_at limit 1;
  if v_biz is null then raise exception 'forbidden'; end if;
  return public._funnel(v_biz, now() - make_interval(days => v_days), now());
end;
$function$;

drop policy if exists sales_reports_owner_select on public.sales_reports;
drop policy if exists sales_reports_member_select on public.sales_reports;
create policy sales_reports_member_select on public.sales_reports for select to authenticated
using (public.is_business_member(business_id));
