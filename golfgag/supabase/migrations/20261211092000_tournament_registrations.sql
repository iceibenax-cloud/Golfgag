begin;

create table public.golf_tournament_registrations (
  tournament_id uuid not null references public.golf_tournaments(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  registered_at timestamptz not null default now(),
  primary key (tournament_id, user_id)
);

create index golf_tournament_registrations_user_idx
  on public.golf_tournament_registrations(user_id);

alter table public.golf_tournament_registrations enable row level security;
revoke all on table public.golf_tournament_registrations from public, anon, authenticated;

create or replace function golfgag_tournament_internal.get_golf_tournament_detail(
  p_tournament_id uuid,
  p_invite_code text default null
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
  v_count integer;
  v_registered boolean;
  v_owner boolean;
  v_window_open boolean;
begin
  if v_user is null or coalesce(auth.jwt()->>'is_anonymous', 'false') = 'true' then
    return null;
  end if;

  select * into v_event from public.golf_tournaments
  where id = p_tournament_id;
  if not found then return null; end if;

  v_owner := v_event.created_by = v_user;
  v_registered := exists (
    select 1 from public.golf_tournament_registrations r
    where r.tournament_id = v_event.id and r.user_id = v_user
  );

  if not (
    v_owner
    or (v_event.visibility = 'public' and v_event.status in (
      'registration_open', 'registration_closed', 'in_progress', 'completed'
    ))
    or (v_registered and v_event.status <> 'draft')
    or (v_event.visibility = 'private' and v_event.status = 'registration_open'
        and coalesce(p_invite_code = v_event.invite_code, false))
  ) then
    return null;
  end if;

  select count(*)::integer into v_count
  from public.golf_tournament_registrations r where r.tournament_id = v_event.id;

  v_window_open := v_event.status = 'registration_open'
    and (v_event.registration_deadline is null or v_event.registration_deadline > now())
    and ((v_event.tournament_date + v_event.tee_off_time) at time zone 'Asia/Bangkok') > now();

  return jsonb_build_object(
    'id', v_event.id,
    'tournament_name', v_event.tournament_name,
    'tournament_date', v_event.tournament_date,
    'tee_off_time', v_event.tee_off_time,
    'description', v_event.description,
    'course_name', (select gc.course_name from public.golf_courses gc where gc.id = v_event.golf_course_id),
    'layouts', coalesce((select jsonb_agg(
      jsonb_build_object('play_order', l.play_order, 'layout_name', l.layout_name, 'hole_count', l.hole_count)
      order by l.play_order)
      from public.golf_tournament_layouts l where l.tournament_id = v_event.id), '[]'::jsonb),
    'competition_type', v_event.competition_type,
    'competition_format', v_event.competition_format,
    'scoring_method', v_event.scoring_method,
    'max_players', v_event.max_players,
    'entry_fee', v_event.entry_fee,
    'registration_deadline', v_event.registration_deadline,
    'visibility', v_event.visibility,
    'status', v_event.status,
    'updated_at', v_event.updated_at,
    'is_owner', v_owner,
    'registered', v_registered,
    'registered_count', v_count,
    'registration_available', v_window_open,
    'owner_invite_code', case when v_owner and v_window_open and v_event.visibility = 'private'
      then v_event.invite_code else null end
  );
end;
$$;

create or replace function golfgag_tournament_internal.join_golf_tournament(
  p_tournament_id uuid,
  p_invite_code text default null
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_event public.golf_tournaments%rowtype;
  v_now timestamptz;
begin
  if v_user is null or coalesce(auth.jwt()->>'is_anonymous', 'false') = 'true' then
    raise exception 'NOT_AUTHORIZED' using errcode = '42501';
  end if;

  -- Serialize joins on this event so two applicants cannot both take the last slot.
  select * into v_event from public.golf_tournaments
  where id = p_tournament_id
    and status <> 'draft'
    and (visibility = 'public' or created_by = v_user
      or (status = 'registration_open' and visibility = 'private' and invite_code = p_invite_code)
      or exists (select 1 from public.golf_tournament_registrations r
        where r.tournament_id = p_tournament_id and r.user_id = v_user))
  for update;

  if not found then
    raise exception 'TOURNAMENT_NOT_AVAILABLE' using errcode = '42501';
  end if;

  if exists (select 1 from public.golf_tournament_registrations r
    where r.tournament_id = v_event.id and r.user_id = v_user) then
    return 'already_registered';
  end if;

  v_now := pg_catalog.clock_timestamp();
  if v_event.status <> 'registration_open'
    or (v_event.registration_deadline is not null and v_event.registration_deadline <= v_now)
    or ((v_event.tournament_date + v_event.tee_off_time) at time zone 'Asia/Bangkok') <= v_now then
    raise exception 'REGISTRATION_CLOSED';
  end if;

  if (select count(*) from public.golf_tournament_registrations r
      where r.tournament_id = v_event.id) >= v_event.max_players then
    raise exception 'TOURNAMENT_FULL';
  end if;

  insert into public.golf_tournament_registrations (tournament_id, user_id, registered_at)
  values (v_event.id, v_user, v_now);

  return 'registered';
end;
$$;

create or replace function golfgag_tournament_internal.list_golf_tournament_registrants(
  p_tournament_id uuid,
  p_offset integer default 0
)
returns table (display_name text, registered_at timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
begin
  if v_user is null or coalesce(auth.jwt()->>'is_anonymous', 'false') = 'true' or not exists (
    select 1 from public.golf_tournaments t
    where t.id = p_tournament_id and t.created_by = v_user
  ) then
    raise exception 'NOT_AUTHORIZED' using errcode = '42501';
  end if;

  return query
    select coalesce(nullif(btrim(p.nickname), ''),
      nullif(btrim(concat_ws(' ', p.first_name, p.last_name)), ''), 'สมาชิก Golfgag'),
      r.registered_at
    from public.golf_tournament_registrations r
    left join public.profiles p on p.id = r.user_id
    where r.tournament_id = p_tournament_id
    order by r.registered_at, r.user_id
    offset greatest(coalesce(p_offset, 0), 0) limit 30;
end;
$$;

-- Expose only an invoker wrapper through the Data API.
create function public.get_golf_tournament_detail(p_tournament_id uuid, p_invite_code text default null)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  select golfgag_tournament_internal.get_golf_tournament_detail(p_tournament_id, p_invite_code);
$$;

revoke all on function golfgag_tournament_internal.get_golf_tournament_detail(uuid, text) from public, anon, authenticated;
revoke all on function public.get_golf_tournament_detail(uuid, text) from public, anon, authenticated;
grant execute on function golfgag_tournament_internal.get_golf_tournament_detail(uuid, text) to authenticated;
grant execute on function public.get_golf_tournament_detail(uuid, text) to authenticated;

-- Expose only an invoker wrapper through the Data API.
create function public.join_golf_tournament(p_tournament_id uuid, p_invite_code text default null)
returns text
language sql
security invoker
set search_path = ''
as $$
  select golfgag_tournament_internal.join_golf_tournament(p_tournament_id, p_invite_code);
$$;

revoke all on function golfgag_tournament_internal.join_golf_tournament(uuid, text) from public, anon, authenticated;
revoke all on function public.join_golf_tournament(uuid, text) from public, anon, authenticated;
grant execute on function golfgag_tournament_internal.join_golf_tournament(uuid, text) to authenticated;
grant execute on function public.join_golf_tournament(uuid, text) to authenticated;

-- Expose only an invoker wrapper through the Data API.
create function public.list_golf_tournament_registrants(p_tournament_id uuid, p_offset integer default 0)
returns table (display_name text, registered_at timestamptz)
language sql
stable
security invoker
set search_path = ''
as $$
  select * from golfgag_tournament_internal.list_golf_tournament_registrants(p_tournament_id, p_offset);
$$;

revoke all on function golfgag_tournament_internal.list_golf_tournament_registrants(uuid, integer) from public, anon, authenticated;
revoke all on function public.list_golf_tournament_registrants(uuid, integer) from public, anon, authenticated;
grant execute on function golfgag_tournament_internal.list_golf_tournament_registrants(uuid, integer) to authenticated;
grant execute on function public.list_golf_tournament_registrants(uuid, integer) to authenticated;

commit;
