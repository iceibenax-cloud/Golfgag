-- Give the caller a minimal list of tournaments they own or joined.
-- Do not widen direct table access or return invitation codes or participant data.
create or replace function golfgag_tournament_internal.list_my_golf_tournaments()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with caller as (
    select auth.uid() as id
    where coalesce(auth.jwt()->>'is_anonymous', 'false') <> 'true'
  ),
  mine as (
    select t.id, t.tournament_name, t.tournament_date, t.tee_off_time,
           t.competition_type, t.competition_format, t.status, true as is_owner
    from public.golf_tournaments t
    join caller c on t.created_by = c.id
    union all
    select t.id, t.tournament_name, t.tournament_date, t.tee_off_time,
           t.competition_type, t.competition_format, t.status, false as is_owner
    from caller c
    join public.golf_tournament_registrations r on r.user_id = c.id
    join public.golf_tournaments t on t.id = r.tournament_id
    where t.created_by is distinct from c.id
      and t.status in ('registration_open', 'registration_closed', 'in_progress', 'completed', 'cancelled')
  )
  select coalesce(jsonb_agg(to_jsonb(m) order by m.tournament_date, m.tee_off_time, m.id), '[]'::jsonb)
  from mine m;
$$;

create or replace function public.list_my_golf_tournaments()
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  select golfgag_tournament_internal.list_my_golf_tournaments();
$$;

revoke all on function golfgag_tournament_internal.list_my_golf_tournaments() from public, anon;
revoke all on function public.list_my_golf_tournaments() from public, anon;
grant execute on function golfgag_tournament_internal.list_my_golf_tournaments() to authenticated;
grant execute on function public.list_my_golf_tournaments() to authenticated;
