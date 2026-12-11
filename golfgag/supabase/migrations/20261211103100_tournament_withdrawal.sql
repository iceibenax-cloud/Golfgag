-- A player can give up only their own place, while registration is open.
create function golfgag_tournament_internal.withdraw_golf_tournament(p_tournament_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_event public.golf_tournaments%rowtype;
  v_now timestamptz;
  v_tee_off timestamptz;
begin
  if v_user is null or coalesce(auth.jwt()->>'is_anonymous', 'false') = 'true' then
    raise exception 'NOT_AUTHORIZED' using errcode = '42501';
  end if;

  -- Take the same event lock as join before releasing a place.
  select * into v_event from public.golf_tournaments t
  where t.id = p_tournament_id
    and exists (
      select 1 from public.golf_tournament_registrations r
      where r.tournament_id = t.id and r.user_id = v_user
    )
  for update;

  -- Do not disclose whether an inaccessible tournament exists.
  if not found then return 'not_registered'; end if;

  -- A duplicate withdrawal may have finished while this call waited for the lock.
  if not exists (
    select 1 from public.golf_tournament_registrations r
    where r.tournament_id = v_event.id and r.user_id = v_user
  ) then
    return 'not_registered';
  end if;

  v_now := pg_catalog.clock_timestamp();
  v_tee_off := (v_event.tournament_date + v_event.tee_off_time) at time zone 'Asia/Bangkok';
  if v_event.status is distinct from 'registration_open'
    or (v_event.registration_deadline is not null and v_event.registration_deadline <= v_now)
    or v_tee_off is null or v_tee_off <= v_now then
    raise exception 'REGISTRATION_CLOSED';
  end if;

  delete from public.golf_tournament_registrations r
  where r.tournament_id = v_event.id and r.user_id = v_user;
  if not found then return 'not_registered'; end if;

  return 'withdrawn';
end;
$$;

create function public.withdraw_golf_tournament(p_tournament_id uuid)
returns text
language sql
security invoker
set search_path = ''
as $$
  select golfgag_tournament_internal.withdraw_golf_tournament(p_tournament_id);
$$;

revoke all on function golfgag_tournament_internal.withdraw_golf_tournament(uuid) from public, anon, authenticated;
revoke all on function public.withdraw_golf_tournament(uuid) from public, anon, authenticated;
grant execute on function golfgag_tournament_internal.withdraw_golf_tournament(uuid) to authenticated;
grant execute on function public.withdraw_golf_tournament(uuid) to authenticated;
