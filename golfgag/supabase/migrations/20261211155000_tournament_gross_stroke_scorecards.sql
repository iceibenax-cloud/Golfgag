-- Private scorecards for individual gross stroke play. The owner starts/closes;
-- score writes are scoped to the signed-in player and compare the previous hole value.
create table golfgag_tournament_internal.stroke_rounds (
  tournament_id uuid primary key references public.golf_tournaments(id) on delete cascade,
  pars integer[] not null check (cardinality(pars) in (9, 18, 27, 36)),
  started_at timestamptz not null,
  closed_at timestamptz
);
create table golfgag_tournament_internal.stroke_cards (
  tournament_id uuid not null references golfgag_tournament_internal.stroke_rounds(tournament_id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  strokes integer[] not null,
  primary key (tournament_id,user_id)
);
alter table golfgag_tournament_internal.stroke_rounds enable row level security;
alter table golfgag_tournament_internal.stroke_cards enable row level security;
revoke all on golfgag_tournament_internal.stroke_rounds, golfgag_tournament_internal.stroke_cards from public, anon, authenticated;

create function golfgag_tournament_internal.get_golf_tournament_stroke_round(p_tournament_id uuid)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_event public.golf_tournaments%rowtype;
  v_round golfgag_tournament_internal.stroke_rounds%rowtype;
  v_card integer[];
  v_owner boolean;
  v_published boolean;
begin
  if v_user is null or coalesce(auth.jwt()->>'is_anonymous','false')='true' then return null; end if;
  select * into v_event from public.golf_tournaments where id = p_tournament_id;
  if not found then return null; end if;
  v_owner := v_event.created_by = v_user;
  select * into v_round from golfgag_tournament_internal.stroke_rounds where tournament_id = p_tournament_id;
  select strokes into v_card from golfgag_tournament_internal.stroke_cards
  where tournament_id = p_tournament_id and user_id = v_user;
  if v_event.status in ('draft','cancelled') or (not v_owner and v_card is null) then return null; end if;
  v_published := exists (
    select 1 from golfgag_tournament_internal.pairings_publications
    where tournament_id = p_tournament_id
      and pairings_version = golfgag_tournament_internal.pairings_version(p_tournament_id)
  );
  return jsonb_build_object(
    'started', v_round.started_at is not null,
    'closed', v_round.closed_at is not null or v_event.status = 'completed',
    'can_start', coalesce(v_owner and v_round.started_at is null
      and v_event.status in ('registration_open','registration_closed') and v_published
      and v_event.tournament_date = (now() at time zone 'Asia/Bangkok')::date,false),
    'can_close', coalesce(v_owner and v_round.started_at is not null and v_round.closed_at is null and v_event.status = 'in_progress',false),
    'can_score', coalesce(v_card is not null and v_round.closed_at is null and v_event.status = 'in_progress',false),
    'pars', v_round.pars, 'strokes', v_card,
    'cards_total', case when v_owner and v_round.started_at is not null then (
      select count(*) from golfgag_tournament_internal.stroke_cards where tournament_id = p_tournament_id) end,
    'cards_complete', case when v_owner and v_round.started_at is not null then (
      select count(*) from golfgag_tournament_internal.stroke_cards
      where tournament_id = p_tournament_id and array_position(strokes,null) is null) end
  );
end;
$$;

create function golfgag_tournament_internal.set_golf_tournament_stroke_round(p_tournament_id uuid, p_close boolean)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_event public.golf_tournaments%rowtype;
  v_round golfgag_tournament_internal.stroke_rounds%rowtype;
  v_pars integer[];
  v_now timestamptz;
begin
  if v_user is null or coalesce(auth.jwt()->>'is_anonymous','false')='true' then
    raise exception 'NOT_AUTHORIZED' using errcode='42501';
  end if;
  if p_close is null then raise exception 'INVALID_STATE'; end if;
  select * into v_event from public.golf_tournaments where id = p_tournament_id and created_by = v_user for update;
  if not found then raise exception 'NOT_AUTHORIZED' using errcode='42501'; end if;
  if v_event.competition_type is distinct from 'individual' or v_event.competition_format is distinct from 'stroke_play'
    or v_event.scoring_method is distinct from 'gross' then raise exception 'UNSUPPORTED_FORMAT'; end if;
  select * into v_round from golfgag_tournament_internal.stroke_rounds where tournament_id = p_tournament_id;
  v_now := pg_catalog.clock_timestamp();
  if p_close then
    if v_round.started_at is null then raise exception 'INVALID_STATE'; end if;
    if v_round.closed_at is not null then return golfgag_tournament_internal.get_golf_tournament_stroke_round(p_tournament_id); end if;
    if v_event.status is distinct from 'in_progress' then raise exception 'INVALID_STATE'; end if;
    update golfgag_tournament_internal.stroke_rounds set closed_at = v_now where tournament_id = p_tournament_id;
    update public.golf_tournaments set status='completed',updated_at=v_now where id=p_tournament_id;
  else
    if v_round.started_at is not null then return golfgag_tournament_internal.get_golf_tournament_stroke_round(p_tournament_id); end if;
    if not coalesce(v_event.status in ('registration_open','registration_closed')
      and v_event.tournament_date = (v_now at time zone 'Asia/Bangkok')::date,false) then
      raise exception 'INVALID_STATE';
    end if;
    if not exists (select 1 from golfgag_tournament_internal.pairings_publications
      where tournament_id=p_tournament_id and pairings_version=golfgag_tournament_internal.pairings_version(p_tournament_id)) then
      raise exception 'PUBLISH_PAIRINGS_FIRST';
    end if;
    select array_agg(p.par order by l.play_order,p.ordinal) into v_pars
    from public.golf_tournament_layouts l
    cross join lateral unnest(l.hole_pars) with ordinality p(par,ordinal)
    where l.tournament_id=p_tournament_id;
    if v_pars is null or cardinality(v_pars) not in (9,18,27,36)
      or exists (select 1 from unnest(v_pars) x(par) where x.par is null or x.par not between 3 and 6) then
      raise exception 'INVALID_LAYOUT';
    end if;
    insert into golfgag_tournament_internal.stroke_rounds values (p_tournament_id,v_pars,v_now,null);
    insert into golfgag_tournament_internal.stroke_cards (tournament_id,user_id,strokes)
    select p_tournament_id,r.user_id,array_fill(null::integer,array[cardinality(v_pars)])
    from public.golf_tournament_registrations r
    where r.tournament_id=p_tournament_id and r.checked_in_at is not null and r.flight_number is not null;
    if not found then raise exception 'NO_PLAYERS'; end if;
    update public.golf_tournaments set status='in_progress',updated_at=v_now where id=p_tournament_id;
  end if;
  return golfgag_tournament_internal.get_golf_tournament_stroke_round(p_tournament_id);
end;
$$;

create function golfgag_tournament_internal.save_golf_tournament_stroke(
  p_tournament_id uuid,p_hole integer,p_expected integer,p_strokes integer
)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_status text;
  v_card integer[];
begin
  if v_user is null or coalesce(auth.jwt()->>'is_anonymous','false')='true' then
    raise exception 'NOT_AUTHORIZED' using errcode='42501';
  end if;
  if p_hole is null or (p_strokes is not null and p_strokes not between 1 and 30) then
    raise exception 'INVALID_STROKES';
  end if;
  -- Scorecards may write concurrently; start and close take an exclusive event lock.
  select status into v_status from public.golf_tournaments where id=p_tournament_id for key share;
  select strokes into v_card from golfgag_tournament_internal.stroke_cards
  where tournament_id=p_tournament_id and user_id=v_user for update;
  if not found then raise exception 'NOT_AUTHORIZED' using errcode='42501'; end if;
  if v_status is distinct from 'in_progress' or not exists (
    select 1 from golfgag_tournament_internal.stroke_rounds where tournament_id=p_tournament_id and closed_at is null) then
    raise exception 'ROUND_CLOSED';
  end if;
  if p_hole<1 or p_hole>cardinality(v_card) then raise exception 'INVALID_STROKES'; end if;
  if v_card[p_hole] is distinct from p_expected and v_card[p_hole] is distinct from p_strokes then
    raise exception 'SCORE_CHANGED';
  end if;
  if v_card[p_hole] is distinct from p_strokes then
    update golfgag_tournament_internal.stroke_cards set strokes[p_hole]=p_strokes
    where tournament_id=p_tournament_id and user_id=v_user;
  end if;
  return golfgag_tournament_internal.get_golf_tournament_stroke_round(p_tournament_id);
end;
$$;

create function public.get_golf_tournament_stroke_round(p_tournament_id uuid)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select golfgag_tournament_internal.get_golf_tournament_stroke_round(p_tournament_id);
$$;
revoke all on function golfgag_tournament_internal.get_golf_tournament_stroke_round(uuid) from public, anon, authenticated;
revoke all on function public.get_golf_tournament_stroke_round(uuid) from public, anon, authenticated;
grant execute on function golfgag_tournament_internal.get_golf_tournament_stroke_round(uuid) to authenticated;
grant execute on function public.get_golf_tournament_stroke_round(uuid) to authenticated;

create function public.set_golf_tournament_stroke_round(p_tournament_id uuid,p_close boolean)
returns jsonb language sql security invoker set search_path = '' as $$
  select golfgag_tournament_internal.set_golf_tournament_stroke_round(p_tournament_id,p_close);
$$;
revoke all on function golfgag_tournament_internal.set_golf_tournament_stroke_round(uuid,boolean) from public, anon, authenticated;
revoke all on function public.set_golf_tournament_stroke_round(uuid,boolean) from public, anon, authenticated;
grant execute on function golfgag_tournament_internal.set_golf_tournament_stroke_round(uuid,boolean) to authenticated;
grant execute on function public.set_golf_tournament_stroke_round(uuid,boolean) to authenticated;

create function public.save_golf_tournament_stroke(p_tournament_id uuid,p_hole integer,p_expected integer,p_strokes integer)
returns jsonb language sql security invoker set search_path = '' as $$
  select golfgag_tournament_internal.save_golf_tournament_stroke(p_tournament_id,p_hole,p_expected,p_strokes);
$$;
revoke all on function golfgag_tournament_internal.save_golf_tournament_stroke(uuid,integer,integer,integer) from public, anon, authenticated;
revoke all on function public.save_golf_tournament_stroke(uuid,integer,integer,integer) from public, anon, authenticated;
grant execute on function golfgag_tournament_internal.save_golf_tournament_stroke(uuid,integer,integer,integer) to authenticated;
grant execute on function public.save_golf_tournament_stroke(uuid,integer,integer,integer) to authenticated;
