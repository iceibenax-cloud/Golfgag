-- Each start slot is private until the organizer publishes the current grouping.
create table golfgag_tournament_internal.flight_start_details (
  tournament_id uuid not null references public.golf_tournaments(id) on delete cascade,
  flight_number integer not null check (flight_number between 1 and 9999),
  tee_time time without time zone check (tee_time < time '24:00' and extract(second from tee_time) = 0),
  start_hole integer check (start_hole between 1 and 18),
  primary key (tournament_id, flight_number),
  check (tee_time is not null or start_hole is not null)
);
alter table golfgag_tournament_internal.flight_start_details enable row level security;
revoke all on table golfgag_tournament_internal.flight_start_details from public, anon, authenticated;

create or replace function golfgag_tournament_internal.pairings_version(p_tournament_id uuid)
returns text
language sql
stable
set search_path = ''
as $$
  with registered as (
    select md5(coalesce(string_agg(r.check_in_key::text || ':' || coalesce(r.flight_number::text, '-'),
      ',' order by r.check_in_key), '')) as signature
    from public.golf_tournament_registrations r
    where r.tournament_id = p_tournament_id and r.checked_in_at is not null
  ), times as (
    select string_agg(s.flight_number::text || ':' || coalesce(s.tee_time::text, '-') ||
      ':' || coalesce(s.start_hole::text, '-'), ',' order by s.flight_number) as schedule
    from golfgag_tournament_internal.flight_start_details s
    where s.tournament_id = p_tournament_id and exists (
      select 1 from public.golf_tournament_registrations r
      where r.tournament_id = s.tournament_id and r.flight_number = s.flight_number and r.checked_in_at is not null)
  )
  select case when times.schedule is null then registered.signature
    else md5(registered.signature || '/' || times.schedule) end
  from registered cross join times;
$$;

create or replace function golfgag_tournament_internal.get_golf_tournament_pairings(p_tournament_id uuid)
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
    'published_at', (select published_at
      from golfgag_tournament_internal.pairings_publications
      where tournament_id = v_event.id
        and pairings_version = golfgag_tournament_internal.pairings_version(v_event.id)),
    'version', golfgag_tournament_internal.pairings_version(v_event.id),
    'can_edit', coalesce(v_event.status in ('registration_open', 'registration_closed', 'in_progress')
      and v_event.tournament_date = (now() at time zone 'Asia/Bangkok')::date, false),
    'start_details', coalesce((
      select jsonb_agg(jsonb_build_object('flight_number', s.flight_number,
        'tee_time', to_char(date '2000-01-01' + s.tee_time, 'HH24:MI'), 'start_hole', s.start_hole) order by s.flight_number)
      from golfgag_tournament_internal.flight_start_details s where s.tournament_id = v_event.id
        and exists (select 1 from public.golf_tournament_registrations r where r.tournament_id = v_event.id
          and r.checked_in_at is not null and r.flight_number = s.flight_number)
    ), '[]'::jsonb),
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

create or replace function golfgag_tournament_internal.get_my_golf_tournament_flight(p_tournament_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_flight integer;
  v_time time;
  v_hole integer;
begin
  if v_user is null or coalesce(auth.jwt()->>'is_anonymous', 'false') = 'true' then
    return null;
  end if;

  select r.flight_number into v_flight
  from public.golf_tournament_registrations r
  join public.golf_tournaments t on t.id = r.tournament_id
  join golfgag_tournament_internal.pairings_publications p on p.tournament_id = t.id
  where t.id = p_tournament_id and r.user_id = v_user
    and r.checked_in_at is not null and r.flight_number is not null
    and t.status in ('registration_open', 'registration_closed', 'in_progress', 'completed')
    and p.pairings_version = golfgag_tournament_internal.pairings_version(t.id);
  if not found then return null; end if;

  select s.tee_time, s.start_hole into v_time, v_hole
  from golfgag_tournament_internal.flight_start_details s
  where s.tournament_id = p_tournament_id and s.flight_number = v_flight;

  return jsonb_build_object(
    'flight_number', v_flight,
    'tee_time', to_char(date '2000-01-01' + v_time, 'HH24:MI'),
    'start_hole', v_hole,
    'players', (select jsonb_agg(jsonb_build_object(
      'nickname', coalesce(nullif(btrim(p.nickname), ''), 'สมาชิก Golfgag'),
      'is_me', r.user_id = v_user
    ) order by (r.user_id = v_user) desc, r.checked_in_at, r.check_in_key)
    from public.golf_tournament_registrations r
    left join public.profiles p on p.id = r.user_id
    where r.tournament_id = p_tournament_id and r.flight_number = v_flight and r.checked_in_at is not null)
  );
end;
$$;

create function golfgag_tournament_internal.set_golf_tournament_flight_start(
  p_tournament_id uuid, p_expected_version text, p_flight_number integer,
  p_tee_time time without time zone, p_start_hole integer
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_event public.golf_tournaments%rowtype;
  v_changed boolean;
begin
  if v_user is null or coalesce(auth.jwt()->>'is_anonymous', 'false') = 'true' then
    raise exception 'NOT_AUTHORIZED' using errcode = '42501';
  end if;

  select * into v_event from public.golf_tournaments where id = p_tournament_id and created_by = v_user for update;
  if not found then raise exception 'NOT_AUTHORIZED' using errcode = '42501'; end if;

  if not coalesce(v_event.status in ('registration_open', 'registration_closed', 'in_progress')
    and v_event.tournament_date = (pg_catalog.clock_timestamp() at time zone 'Asia/Bangkok')::date, false) then
    raise exception 'PAIRINGS_CLOSED';
  end if;
  if p_expected_version is distinct from golfgag_tournament_internal.pairings_version(v_event.id) then
    raise exception 'PAIRINGS_CHANGED';
  end if;
  if not exists (select 1 from public.golf_tournament_registrations
    where tournament_id = v_event.id and flight_number = p_flight_number and checked_in_at is not null) then
    raise exception 'FLIGHT_NOT_FOUND';
  end if;
  if (p_tee_time is not null and (p_tee_time >= time '24:00' or extract(second from p_tee_time) <> 0))
    or (p_start_hole is not null and p_start_hole not between 1 and 18) then
    raise exception 'INVALID_FLIGHT_START';
  end if;

  if p_tee_time is null and p_start_hole is null then
    delete from golfgag_tournament_internal.flight_start_details
    where tournament_id = v_event.id and flight_number = p_flight_number;
    v_changed := found;
  else
    insert into golfgag_tournament_internal.flight_start_details as s (tournament_id, flight_number, tee_time, start_hole)
      values (v_event.id, p_flight_number, p_tee_time, p_start_hole)
    on conflict (tournament_id, flight_number) do update
      set tee_time = excluded.tee_time, start_hole = excluded.start_hole
      where s.tee_time is distinct from excluded.tee_time or s.start_hole is distinct from excluded.start_hole;
    v_changed := found;
  end if;

  if v_changed then
    delete from golfgag_tournament_internal.pairings_publications where tournament_id = v_event.id;
  end if;
  return golfgag_tournament_internal.get_golf_tournament_pairings(v_event.id);
end;
$$;

create function public.set_golf_tournament_flight_start(
  p_tournament_id uuid, p_expected_version text, p_flight_number integer,
  p_tee_time time without time zone, p_start_hole integer
)
returns jsonb language sql security invoker set search_path = '' as $$
  select golfgag_tournament_internal.set_golf_tournament_flight_start(p_tournament_id,p_expected_version,p_flight_number,p_tee_time,p_start_hole);
$$;

revoke all on function golfgag_tournament_internal.set_golf_tournament_flight_start(uuid,text,integer,time without time zone,integer) from public, anon, authenticated;
revoke all on function public.set_golf_tournament_flight_start(uuid,text,integer,time without time zone,integer) from public, anon, authenticated;
grant execute on function golfgag_tournament_internal.set_golf_tournament_flight_start(uuid,text,integer,time without time zone,integer) to authenticated;
grant execute on function public.set_golf_tournament_flight_start(uuid,text,integer,time without time zone,integer) to authenticated;
