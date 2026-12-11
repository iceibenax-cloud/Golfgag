-- Check-in is organizer-only and uses the tournament's calendar date in Bangkok.
alter table public.golf_tournament_registrations
  add column check_in_key uuid not null default pg_catalog.gen_random_uuid(),
  add column checked_in_at timestamptz,
  add constraint golf_tournament_registrations_check_in_key_unique unique (check_in_key);

create function golfgag_tournament_internal.get_golf_tournament_check_in(
  p_tournament_id uuid, p_offset integer default 0
)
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

  select * into v_event from public.golf_tournaments
  where id = p_tournament_id and created_by = v_user;
  if not found then
    raise exception 'NOT_AUTHORIZED' using errcode = '42501';
  end if;

  return jsonb_build_object(
    'can_check_in', coalesce(v_event.status in ('registration_open', 'registration_closed', 'in_progress')
      and v_event.tournament_date = (now() at time zone 'Asia/Bangkok')::date, false),
    'registered_count', (select count(*) from public.golf_tournament_registrations
      where tournament_id = v_event.id),
    'checked_in_count', (select count(*) from public.golf_tournament_registrations
      where tournament_id = v_event.id and checked_in_at is not null),
    'registrants', coalesce((
      select jsonb_agg(to_jsonb(person) order by person.registered_at, person.check_in_key)
      from (
        select r.check_in_key, r.registered_at, r.checked_in_at,
          case when names.full_name is not null and names.nickname is not null
            and names.full_name <> names.nickname
            then names.full_name || ' (' || names.nickname || ')'
            else coalesce(names.full_name, names.nickname, 'สมาชิก Golfgag')
          end as display_name
        from public.golf_tournament_registrations r
        left join public.profiles p on p.id = r.user_id
        cross join lateral (
          select nullif(concat_ws(' ', nullif(btrim(p.first_name), ''), nullif(btrim(p.last_name), '')), '') as full_name,
            nullif(btrim(p.nickname), '') as nickname
        ) names
        where r.tournament_id = v_event.id
        order by r.registered_at, r.check_in_key
        offset greatest(coalesce(p_offset, 0), 0) limit 30
      ) person
    ), '[]'::jsonb)
  );
end;
$$;

create function golfgag_tournament_internal.set_golf_tournament_check_in(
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
  set checked_in_at = case when p_checked_in then coalesce(r.checked_in_at, v_now) else null end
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

create function public.get_golf_tournament_check_in(p_tournament_id uuid, p_offset integer default 0)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  select golfgag_tournament_internal.get_golf_tournament_check_in(p_tournament_id, p_offset);
$$;

create function public.set_golf_tournament_check_in(p_tournament_id uuid, p_check_in_key uuid, p_checked_in boolean)
returns jsonb
language sql
security invoker
set search_path = ''
as $$
  select golfgag_tournament_internal.set_golf_tournament_check_in(p_tournament_id, p_check_in_key, p_checked_in);
$$;

revoke all on function golfgag_tournament_internal.get_golf_tournament_check_in(uuid, integer) from public, anon, authenticated;
revoke all on function public.get_golf_tournament_check_in(uuid, integer) from public, anon, authenticated;
revoke all on function golfgag_tournament_internal.set_golf_tournament_check_in(uuid, uuid, boolean) from public, anon, authenticated;
revoke all on function public.set_golf_tournament_check_in(uuid, uuid, boolean) from public, anon, authenticated;
grant execute on function golfgag_tournament_internal.get_golf_tournament_check_in(uuid, integer) to authenticated;
grant execute on function public.get_golf_tournament_check_in(uuid, integer) to authenticated;
grant execute on function golfgag_tournament_internal.set_golf_tournament_check_in(uuid, uuid, boolean) to authenticated;
grant execute on function public.set_golf_tournament_check_in(uuid, uuid, boolean) to authenticated;
