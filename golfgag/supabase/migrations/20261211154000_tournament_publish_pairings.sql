create table golfgag_tournament_internal.pairings_publications (
  tournament_id uuid primary key references public.golf_tournaments(id) on delete cascade,
  pairings_version text not null,
  published_at timestamptz not null
);
alter table golfgag_tournament_internal.pairings_publications enable row level security;
revoke all on table golfgag_tournament_internal.pairings_publications from public, anon, authenticated;

-- Changing the checked-in list or an assignment invalidates the announcement.
-- This runs within the same event-locked transaction as normal organizer edits.
create function golfgag_tournament_internal.invalidate_pairings_publication()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    if old.checked_in_at is not null then
      delete from golfgag_tournament_internal.pairings_publications where tournament_id = old.tournament_id;
    end if;
  elsif tg_op = 'INSERT' then
    if new.checked_in_at is not null then
      delete from golfgag_tournament_internal.pairings_publications where tournament_id = new.tournament_id;
    end if;
  elsif (old.checked_in_at is null) is distinct from (new.checked_in_at is null)
    or old.flight_number is distinct from new.flight_number then
    delete from golfgag_tournament_internal.pairings_publications where tournament_id = new.tournament_id;
  end if;
  return null;
end;
$$;
revoke all on function golfgag_tournament_internal.invalidate_pairings_publication() from public, anon, authenticated;
create trigger invalidate_pairings_publication
after insert or delete or update of checked_in_at, flight_number on public.golf_tournament_registrations
for each row execute function golfgag_tournament_internal.invalidate_pairings_publication();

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

create function golfgag_tournament_internal.set_golf_tournament_pairings_publication(
  p_tournament_id uuid, p_expected_version text, p_publish boolean
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_event public.golf_tournaments%rowtype;
  v_version text;
  v_now timestamptz;
begin
  if v_user is null or coalesce(auth.jwt()->>'is_anonymous', 'false') = 'true' then
    raise exception 'NOT_AUTHORIZED' using errcode = '42501';
  end if;
  if p_publish is null then raise exception 'INVALID_PUBLICATION'; end if;

  select * into v_event from public.golf_tournaments where id = p_tournament_id and created_by = v_user for update;
  if not found then raise exception 'NOT_AUTHORIZED' using errcode = '42501'; end if;

  if not p_publish then
    delete from golfgag_tournament_internal.pairings_publications where tournament_id = v_event.id;
    return golfgag_tournament_internal.get_golf_tournament_pairings(v_event.id);
  end if;

  v_now := pg_catalog.clock_timestamp();
  if not coalesce(v_event.status in ('registration_open', 'registration_closed', 'in_progress')
    and v_event.tournament_date = (v_now at time zone 'Asia/Bangkok')::date, false) then
    raise exception 'PAIRINGS_CLOSED';
  end if;
  v_version := golfgag_tournament_internal.pairings_version(v_event.id);
  if p_expected_version is distinct from v_version then raise exception 'PAIRINGS_CHANGED'; end if;

  if not exists (select 1 from public.golf_tournament_registrations
      where tournament_id = v_event.id and checked_in_at is not null)
    or exists (select 1 from public.golf_tournament_registrations
      where tournament_id = v_event.id and checked_in_at is not null and flight_number is null) then
    raise exception 'PAIRINGS_INCOMPLETE';
  end if;

  insert into golfgag_tournament_internal.pairings_publications (tournament_id, pairings_version, published_at)
  values (v_event.id, v_version, v_now)
  on conflict (tournament_id) do update
    set pairings_version = excluded.pairings_version, published_at = excluded.published_at
    where pairings_publications.pairings_version is distinct from excluded.pairings_version;

  return golfgag_tournament_internal.get_golf_tournament_pairings(v_event.id);
end;
$$;

create function golfgag_tournament_internal.get_my_golf_tournament_flight(p_tournament_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_flight integer;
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

  return jsonb_build_object(
    'flight_number', v_flight,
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

create function public.set_golf_tournament_pairings_publication(p_tournament_id uuid, p_expected_version text, p_publish boolean)
returns jsonb language sql security invoker set search_path = '' as $$
  select golfgag_tournament_internal.set_golf_tournament_pairings_publication(p_tournament_id,p_expected_version,p_publish);
$$;
create function public.get_my_golf_tournament_flight(p_tournament_id uuid)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select golfgag_tournament_internal.get_my_golf_tournament_flight(p_tournament_id);
$$;

revoke all on function golfgag_tournament_internal.set_golf_tournament_pairings_publication(uuid,text,boolean) from public, anon, authenticated;
revoke all on function public.set_golf_tournament_pairings_publication(uuid,text,boolean) from public, anon, authenticated;
revoke all on function golfgag_tournament_internal.get_my_golf_tournament_flight(uuid) from public, anon, authenticated;
revoke all on function public.get_my_golf_tournament_flight(uuid) from public, anon, authenticated;
grant execute on function golfgag_tournament_internal.set_golf_tournament_pairings_publication(uuid,text,boolean) to authenticated;
grant execute on function public.set_golf_tournament_pairings_publication(uuid,text,boolean) to authenticated;
grant execute on function golfgag_tournament_internal.get_my_golf_tournament_flight(uuid) to authenticated;
grant execute on function public.get_my_golf_tournament_flight(uuid) to authenticated;
