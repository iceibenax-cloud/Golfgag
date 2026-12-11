begin;

create schema golfgag_tournament_internal;
revoke all on schema golfgag_tournament_internal from public, anon, authenticated;
grant usage on schema golfgag_tournament_internal to authenticated;

create or replace function golfgag_tournament_internal.open_golf_tournament_registration(
  p_tournament_id uuid,
  p_expected_updated_at timestamptz
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_event public.golf_tournaments%rowtype;
  v_tee_off timestamptz;
  v_now timestamptz;
begin
  if v_user_id is null or coalesce(auth.jwt()->>'is_anonymous', 'false') = 'true' then
    raise exception 'NOT_AUTHORIZED' using errcode = '42501';
  end if;

  select * into v_event
  from public.golf_tournaments
  where id = p_tournament_id and created_by = v_user_id
  for update;

  if not found then
    raise exception 'NOT_AUTHORIZED' using errcode = '42501';
  end if;
  if v_event.status is distinct from 'draft' then
    raise exception 'NOT_DRAFT';
  end if;
  if v_event.updated_at is distinct from p_expected_updated_at then
    raise exception 'TOURNAMENT_CHANGED';
  end if;

  v_tee_off := (v_event.tournament_date + v_event.tee_off_time) at time zone 'Asia/Bangkok';
  v_now := pg_catalog.clock_timestamp();
  if v_tee_off is null or v_tee_off <= v_now
    or (v_event.registration_deadline is not null and
       (v_event.registration_deadline <= v_now or v_event.registration_deadline > v_tee_off)) then
    raise exception 'INVALID_SCHEDULE';
  end if;

  if v_event.max_players is null or v_event.max_players <= 0
    or v_event.entry_fee is null or v_event.entry_fee < 0
    or v_event.golf_course_id is null
    or not exists (select 1 from public.golf_courses where id = v_event.golf_course_id)
    or not exists (select 1 from public.golf_tournament_layouts where tournament_id = v_event.id) then
    raise exception 'INCOMPLETE_TOURNAMENT';
  end if;

  update public.golf_tournaments
  set status = 'registration_open', updated_at = v_now
  where id = v_event.id and created_by = v_user_id and status = 'draft';

  return 'registration_open';
end;
$$;

-- Expose only an invoker wrapper through the Data API.
create function public.open_golf_tournament_registration(p_tournament_id uuid, p_expected_updated_at timestamptz)
returns text
language sql
security invoker
set search_path = ''
as $$
  select golfgag_tournament_internal.open_golf_tournament_registration(p_tournament_id, p_expected_updated_at);
$$;

revoke all on function golfgag_tournament_internal.open_golf_tournament_registration(uuid, timestamptz) from public, anon, authenticated;
revoke all on function public.open_golf_tournament_registration(uuid, timestamptz) from public, anon, authenticated;
grant execute on function golfgag_tournament_internal.open_golf_tournament_registration(uuid, timestamptz) to authenticated;
grant execute on function public.open_golf_tournament_registration(uuid, timestamptz) to authenticated;

commit;
