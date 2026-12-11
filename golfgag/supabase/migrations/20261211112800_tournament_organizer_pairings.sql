-- Flight assignments belong to a checked-in registration, not to an account profile.
alter table public.golf_tournament_registrations
  add column flight_number integer,
  add constraint golf_tournament_registrations_flight_checked_in_check
    check (flight_number is null or (flight_number between 1 and 9999 and checked_in_at is not null));

create or replace function golfgag_tournament_internal.set_golf_tournament_check_in(
  p_tournament_id uuid, p_check_in_key uuid, p_checked_in boolean
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_event public.golf_tournaments%rowtype;
  v_now timestamptz;
  v_checked_in_at timestamptz;
begin
  if v_user is null or coalesce(auth.jwt()->>'is_anonymous', 'false') = 'true' then
    raise exception 'NOT_AUTHORIZED' using errcode = '42501';
  end if;
  if p_checked_in is null then
    raise exception 'INVALID_CHECK_IN';
  end if;

  -- Share the event lock with join/withdraw so counts and edits are consistent.
  select * into v_event from public.golf_tournaments
  where id = p_tournament_id and created_by = v_user
  for update;
  if not found then
    raise exception 'NOT_AUTHORIZED' using errcode = '42501';
  end if;

  v_now := pg_catalog.clock_timestamp();
  if not coalesce(v_event.status in ('registration_open', 'registration_closed', 'in_progress')
    and v_event.tournament_date = (v_now at time zone 'Asia/Bangkok')::date, false) then
    raise exception 'CHECK_IN_CLOSED';
  end if;

  update public.golf_tournament_registrations r
  set checked_in_at = case when p_checked_in then coalesce(r.checked_in_at, v_now) else null end,
      flight_number = case when p_checked_in then r.flight_number else null end
  where r.tournament_id = v_event.id and r.check_in_key = p_check_in_key
  returning r.checked_in_at into v_checked_in_at;
  if not found then
    raise exception 'REGISTRANT_NOT_FOUND';
  end if;

  return jsonb_build_object(
    'checked_in_at', v_checked_in_at,
    'checked_in_count', (select count(*) from public.golf_tournament_registrations
      where tournament_id = v_event.id and checked_in_at is not null),
    'registered_count', (select count(*) from public.golf_tournament_registrations
      where tournament_id = v_event.id)
  );
end;
$$;

create function golfgag_tournament_internal.pairings_version(p_tournament_id uuid)
returns text
language sql
stable
set search_path = ''
as $$
  select md5(coalesce(string_agg(r.check_in_key::text || ':' || coalesce(r.flight_number::text, '-'),
    ',' order by r.check_in_key), ''))
  from public.golf_tournament_registrations r
  where r.tournament_id = p_tournament_id and r.checked_in_at is not null;
$$;
revoke all on function golfgag_tournament_internal.pairings_version(uuid) from public, anon, authenticated;

create function golfgag_tournament_internal.get_golf_tournament_pairings(p_tournament_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_event public.golf_tournaments%rowtype;
begin
  if v_user is null or coalesce(auth.jwt()->>'is_anonymous', 'false') = 'true' then
    raise exception 'NOT_AUTHORIZED' using errcode = '42501';
  end if;

  select * into v_event from public.golf_tournaments where id = p_tournament_id and created_by = v_user;
  if not found then raise exception 'NOT_AUTHORIZED' using errcode = '42501'; end if;

  return jsonb_build_object(
    'version', golfgag_tournament_internal.pairings_version(v_event.id),
    'can_edit', coalesce(v_event.status in ('registration_open', 'registration_closed', 'in_progress')
      and v_event.tournament_date = (now() at time zone 'Asia/Bangkok')::date, false),
    'players', coalesce((
      select jsonb_agg(jsonb_build_object(
        'check_in_key', r.check_in_key,
        'flight_number', r.flight_number,
        'display_name', case
          when names.full_name is not null and names.nickname is not null and names.full_name <> names.nickname
          then names.full_name || ' (' || names.nickname || ')'
          else coalesce(names.full_name, names.nickname, 'สมาชิก Golfgag') end
      ) order by r.checked_in_at, r.check_in_key)
      from public.golf_tournament_registrations r
      left join public.profiles p on p.id = r.user_id
      cross join lateral (
        select nullif(concat_ws(' ', nullif(btrim(p.first_name), ''), nullif(btrim(p.last_name), '')), '') as full_name,
          nullif(btrim(p.nickname), '') as nickname
      ) names
      where r.tournament_id = v_event.id and r.checked_in_at is not null
    ), '[]'::jsonb)
  );
end;
$$;

create function golfgag_tournament_internal.save_golf_tournament_pairings(
  p_tournament_id uuid, p_expected_version text, p_players jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_event public.golf_tournaments%rowtype;
  v_count bigint;
begin
  if v_user is null or coalesce(auth.jwt()->>'is_anonymous', 'false') = 'true' then
    raise exception 'NOT_AUTHORIZED' using errcode = '42501';
  end if;

  -- Shared lock with check-in, withdrawal and registration.
  select * into v_event from public.golf_tournaments where id = p_tournament_id and created_by = v_user for update;
  if not found then raise exception 'NOT_AUTHORIZED' using errcode = '42501'; end if;

  if not coalesce(v_event.status in ('registration_open', 'registration_closed', 'in_progress')
    and v_event.tournament_date = (pg_catalog.clock_timestamp() at time zone 'Asia/Bangkok')::date, false) then
    raise exception 'PAIRINGS_CLOSED';
  end if;

  if p_expected_version is distinct from golfgag_tournament_internal.pairings_version(v_event.id) then
    raise exception 'PAIRINGS_CHANGED';
  end if;

  select count(*) into v_count from public.golf_tournament_registrations r
  where r.tournament_id = v_event.id and r.checked_in_at is not null;

  if jsonb_typeof(p_players) is distinct from 'array' then raise exception 'INVALID_PAIRINGS'; end if;
  if jsonb_array_length(p_players) <> v_count then raise exception 'INVALID_PAIRINGS'; end if;
  if (
    select count(distinct x.check_in_key)
    from jsonb_to_recordset(p_players) as x(check_in_key uuid, flight_number integer)
    join public.golf_tournament_registrations r on r.check_in_key = x.check_in_key
      and r.tournament_id = v_event.id and r.checked_in_at is not null
    where x.flight_number is null or x.flight_number between 1 and 9999
  ) <> v_count then raise exception 'INVALID_PAIRINGS'; end if;
  if exists (
    select 1 from jsonb_to_recordset(p_players) as x(check_in_key uuid, flight_number integer)
    where x.flight_number is not null group by x.flight_number having count(*) > 4
  ) then raise exception 'FLIGHT_FULL'; end if;

  update public.golf_tournament_registrations r set flight_number = x.flight_number
  from jsonb_to_recordset(p_players) as x(check_in_key uuid, flight_number integer)
  where r.tournament_id = v_event.id and r.check_in_key = x.check_in_key
    and r.checked_in_at is not null and r.flight_number is distinct from x.flight_number;

  return golfgag_tournament_internal.get_golf_tournament_pairings(v_event.id);
end;
$$;

create function public.get_golf_tournament_pairings(p_tournament_id uuid)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select golfgag_tournament_internal.get_golf_tournament_pairings(p_tournament_id);
$$;
create function public.save_golf_tournament_pairings(p_tournament_id uuid, p_expected_version text, p_players jsonb)
returns jsonb language sql security invoker set search_path = '' as $$
  select golfgag_tournament_internal.save_golf_tournament_pairings(p_tournament_id, p_expected_version, p_players);
$$;

revoke all on function golfgag_tournament_internal.get_golf_tournament_pairings(uuid) from public, anon, authenticated;
revoke all on function public.get_golf_tournament_pairings(uuid) from public, anon, authenticated;
revoke all on function golfgag_tournament_internal.save_golf_tournament_pairings(uuid, text, jsonb) from public, anon, authenticated;
revoke all on function public.save_golf_tournament_pairings(uuid, text, jsonb) from public, anon, authenticated;
grant execute on function golfgag_tournament_internal.get_golf_tournament_pairings(uuid) to authenticated;
grant execute on function public.get_golf_tournament_pairings(uuid) to authenticated;
grant execute on function golfgag_tournament_internal.save_golf_tournament_pairings(uuid, text, jsonb) to authenticated;
grant execute on function public.save_golf_tournament_pairings(uuid, text, jsonb) to authenticated;
