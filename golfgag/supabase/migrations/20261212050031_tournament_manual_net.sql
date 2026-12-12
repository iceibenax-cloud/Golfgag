-- Manual playing handicap belongs to this tournament, not a player's profile.
-- Snapshot it on the card at the same time the starting roster is locked.
alter table public.golf_tournament_registrations
  add column playing_handicap integer check (playing_handicap between -54 and 108);
alter table golfgag_tournament_internal.stroke_cards
  add column playing_handicap integer check (playing_handicap between -54 and 108);

create function golfgag_tournament_internal.get_golf_tournament_net_handicaps(p_tournament_id uuid,p_offset integer default 0)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_user uuid := auth.uid();
begin
  if v_user is null or coalesce(auth.jwt()->>'is_anonymous','false')='true' or not exists (
    select 1 from public.golf_tournaments t where t.id=p_tournament_id and t.created_by=v_user
      and t.competition_type='individual' and t.competition_format='stroke_play' and t.scoring_method='net'
      and t.status in ('registration_open','registration_closed')
  ) then raise exception 'NOT_AUTHORIZED' using errcode='42501'; end if;
  return (
    with roster as (
      select r.check_in_key as key,r.flight_number,r.playing_handicap,
        coalesce(nullif(btrim(p.nickname),''),'ผู้เล่น Golfgag') as nickname
      from public.golf_tournament_registrations r left join public.profiles p on p.id=r.user_id
      where r.tournament_id=p_tournament_id and r.checked_in_at is not null and r.flight_number is not null
    ), page as (
      select * from roster order by flight_number,nickname,key offset greatest(coalesce(p_offset,0),0) limit 25
    )
    select jsonb_build_object('total',(select count(*) from roster),
      'missing',(select count(*) from roster where playing_handicap is null),
      'players',coalesce((select jsonb_agg(to_jsonb(page) order by flight_number,nickname,key) from page),'[]'::jsonb))
  );
end;
$$;

create function golfgag_tournament_internal.set_golf_tournament_net_handicap(
  p_tournament_id uuid,p_key uuid,p_expected integer,p_handicap integer
)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := auth.uid();
  v_status text;
begin
  if v_user is null or coalesce(auth.jwt()->>'is_anonymous','false')='true' then
    raise exception 'NOT_AUTHORIZED' using errcode='42501';
  end if;
  -- Use the same event lock as starting the round and changing the group roster.
  select status into v_status from public.golf_tournaments
    where id=p_tournament_id and created_by=v_user
      and competition_type='individual' and competition_format='stroke_play' and scoring_method='net'
    for update;
  if not found then raise exception 'NOT_AUTHORIZED' using errcode='42501'; end if;
  if v_status not in ('registration_open','registration_closed') or exists (
    select 1 from golfgag_tournament_internal.stroke_rounds where tournament_id=p_tournament_id
  ) then raise exception 'HANDICAPS_LOCKED'; end if;
  if p_handicap is null or p_handicap not between -54 and 108 then raise exception 'INVALID_HANDICAP'; end if;
  update public.golf_tournament_registrations set playing_handicap=p_handicap
    where tournament_id=p_tournament_id and check_in_key=p_key and checked_in_at is not null and flight_number is not null
      and (playing_handicap is not distinct from p_expected or playing_handicap=p_handicap);
  if not found then raise exception 'HANDICAP_CHANGED'; end if;
  return true;
end;
$$;

create function public.get_golf_tournament_net_handicaps(p_tournament_id uuid,p_offset integer default 0)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select golfgag_tournament_internal.get_golf_tournament_net_handicaps(p_tournament_id,p_offset);
$$;
create function public.set_golf_tournament_net_handicap(p_tournament_id uuid,p_key uuid,p_expected integer,p_handicap integer)
returns boolean language sql security invoker set search_path = '' as $$
  select golfgag_tournament_internal.set_golf_tournament_net_handicap(p_tournament_id,p_key,p_expected,p_handicap);
$$;
revoke all on function golfgag_tournament_internal.get_golf_tournament_net_handicaps(uuid,integer) from public, anon, authenticated;
revoke all on function public.get_golf_tournament_net_handicaps(uuid,integer) from public, anon, authenticated;
revoke all on function golfgag_tournament_internal.set_golf_tournament_net_handicap(uuid,uuid,integer,integer) from public, anon, authenticated;
revoke all on function public.set_golf_tournament_net_handicap(uuid,uuid,integer,integer) from public, anon, authenticated;
grant execute on function golfgag_tournament_internal.get_golf_tournament_net_handicaps(uuid,integer) to authenticated;
grant execute on function public.get_golf_tournament_net_handicaps(uuid,integer) to authenticated;
grant execute on function golfgag_tournament_internal.set_golf_tournament_net_handicap(uuid,uuid,integer,integer) to authenticated;
grant execute on function public.set_golf_tournament_net_handicap(uuid,uuid,integer,integer) to authenticated;

create or replace function golfgag_tournament_internal.set_golf_tournament_stroke_round(p_tournament_id uuid, p_close boolean)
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
    or not coalesce(v_event.scoring_method in ('gross','net'),false) then raise exception 'UNSUPPORTED_FORMAT'; end if;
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
    if v_event.scoring_method='net' and exists (
      select 1 from public.golf_tournament_registrations r
      where r.tournament_id=p_tournament_id and r.checked_in_at is not null and r.flight_number is not null
        and r.playing_handicap is null
    ) then raise exception 'MISSING_PLAYING_HANDICAPS'; end if;
    insert into golfgag_tournament_internal.stroke_rounds (tournament_id,pars,started_at,closed_at)
    values (p_tournament_id,v_pars,v_now,null);
    insert into golfgag_tournament_internal.stroke_cards (tournament_id,user_id,strokes,playing_handicap)
    select p_tournament_id,r.user_id,array_fill(null::integer,array[cardinality(v_pars)]),
      case when v_event.scoring_method='net' then r.playing_handicap end
    from public.golf_tournament_registrations r
    where r.tournament_id=p_tournament_id and r.checked_in_at is not null and r.flight_number is not null;
    if not found then raise exception 'NO_PLAYERS'; end if;
    update public.golf_tournaments set status='in_progress',updated_at=v_now where id=p_tournament_id;
  end if;
  return golfgag_tournament_internal.get_golf_tournament_stroke_round(p_tournament_id);
end;
$$;

create or replace function golfgag_tournament_internal.get_golf_tournament_stroke_round(p_tournament_id uuid)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_event public.golf_tournaments%rowtype;
  v_round golfgag_tournament_internal.stroke_rounds%rowtype;
  v_card integer[];
  v_submitted timestamptz;
  v_handicap integer;
  v_owner boolean;
  v_published boolean;
begin
  if v_user is null or coalesce(auth.jwt()->>'is_anonymous','false')='true' then return null; end if;
  select * into v_event from public.golf_tournaments where id = p_tournament_id;
  if not found then return null; end if;
  v_owner := v_event.created_by = v_user;
  select * into v_round from golfgag_tournament_internal.stroke_rounds where tournament_id = p_tournament_id;
  select strokes,submitted_at,playing_handicap into v_card,v_submitted,v_handicap from golfgag_tournament_internal.stroke_cards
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
    'can_score', coalesce(v_card is not null and v_submitted is null and v_round.closed_at is null and v_event.status = 'in_progress',false),
    'submitted_at',v_submitted,
    'can_manage_submission',coalesce(v_card is not null and v_round.closed_at is null and v_event.status='in_progress',false),
    'cards_submitted',case when v_owner and v_round.started_at is not null then (
      select count(*) from golfgag_tournament_internal.stroke_cards where tournament_id=p_tournament_id and submitted_at is not null) end,
    'cards_waiting_submission',case when v_owner and v_round.started_at is not null then (
      select count(*) from golfgag_tournament_internal.stroke_cards where tournament_id=p_tournament_id
        and submitted_at is null and array_position(strokes,null) is null) end,
    'pars', v_round.pars, 'strokes', v_card, 'playing_handicap',v_handicap,
    'cards_total', case when v_owner and v_round.started_at is not null then (
      select count(*) from golfgag_tournament_internal.stroke_cards where tournament_id = p_tournament_id) end,
    'cards_complete', case when v_owner and v_round.started_at is not null then (
      select count(*) from golfgag_tournament_internal.stroke_cards
      where tournament_id = p_tournament_id and array_position(strokes,null) is null) end
  );
end;
$$;

create or replace function golfgag_tournament_internal.get_golf_tournament_gross_leaderboard(
  p_tournament_id uuid,p_offset integer default 0
)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_event public.golf_tournaments%rowtype;
  v_round golfgag_tournament_internal.stroke_rounds%rowtype;
  v_owner boolean;
  v_holes integer;
  v_live boolean;
  v_net boolean;
begin
  if v_user is null or coalesce(auth.jwt()->>'is_anonymous','false')='true' then return null; end if;
  select * into v_event from public.golf_tournaments where id=p_tournament_id and status in ('in_progress','completed');
  if not found then return null; end if;
  select * into v_round from golfgag_tournament_internal.stroke_rounds where tournament_id=p_tournament_id;
  if not found then return null; end if;
  v_owner := v_event.created_by = v_user;
  v_holes := cardinality(v_round.pars);
  v_net := v_event.scoring_method='net';
  v_live := v_event.status = 'in_progress' and v_round.closed_at is null and v_round.live_leaderboard_enabled;

  if not v_owner then
    if v_live then
      if not exists (select 1 from public.golf_tournament_registrations
        where tournament_id=p_tournament_id and user_id=v_user) then return null; end if;
    else
      if v_event.status <> 'completed' or v_round.closed_at is null or v_round.results_published_at is null then return null; end if;
      if not exists (select 1 from golfgag_tournament_internal.stroke_cards
        where tournament_id=p_tournament_id and user_id=v_user) then return null; end if;
    end if;
  end if;

  return (
    with totals as (
      select c.user_id, coalesce(nullif(btrim(p.nickname),''),'ผู้เล่น Golfgag') as nickname,
        score.holes_played,score.gross,score.to_par,c.playing_handicap
      from golfgag_tournament_internal.stroke_cards c
      left join public.profiles p on p.id=c.user_id
      cross join lateral (
        select count(*)::integer as holes_played,
          coalesce(sum(x.n),0)::integer as gross,
          coalesce(sum(x.n-v_round.pars[x.i::integer]),0)::integer as to_par
        from unnest(c.strokes) with ordinality x(n,i) where x.n is not null
      ) score
      where c.tournament_id=p_tournament_id
    ), ranked as (
      select user_id,rank() over (order by case when v_net then gross-playing_handicap when v_live then to_par else gross end) as place
      from totals where case when v_net then holes_played=v_holes and playing_handicap is not null
        when v_live then holes_played>0 else holes_played=v_holes end
    ), page as (
      select t.user_id,t.nickname,t.holes_played,r.place,
        case when r.place is not null then t.gross end as gross,
        case when r.place is not null then t.to_par-case when v_net then t.playing_handicap else 0 end end as to_par,
        case when v_net and r.place is not null then t.gross-t.playing_handicap end as net
      from totals t left join ranked r using (user_id)
      where v_owner or r.place is not null
      order by r.place nulls last,t.holes_played desc,t.nickname,t.user_id
      offset greatest(coalesce(p_offset,0),0) limit 25
    )
    select jsonb_build_object(
      'live', v_live, 'mode', case when v_net then 'net' else 'gross' end,
      'published', v_round.results_published_at is not null,
      'final', v_round.closed_at is not null and v_event.status='completed',
      'can_publish', coalesce(v_owner and v_round.closed_at is not null and v_event.status='completed'
        and exists (select 1 from ranked),false),
      'holes',v_holes,
      'total_par',(select sum(x.n) from unnest(v_round.pars) x(n)),
      'total_players',(select count(*) from totals),
      'complete_players',(select count(*) from totals where holes_played=v_holes),
      'row_count',case when v_owner then (select count(*) from totals) else (select count(*) from ranked) end,
      'rows',coalesce((select jsonb_agg(jsonb_build_object(
        'place',p.place,'gross',p.gross,'net',p.net,'to_par',p.to_par,'nickname',p.nickname,'holes_played',p.holes_played,'is_me',p.user_id=v_user
      ) order by p.place nulls last,p.holes_played desc,p.nickname,p.user_id) from page p),'[]'::jsonb)
    )
  );
end;
$$;

create or replace function golfgag_tournament_internal.export_golf_tournament_gross_results(p_tournament_id uuid)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_event public.golf_tournaments%rowtype;
  v_round golfgag_tournament_internal.stroke_rounds%rowtype;
  v_holes integer;
  v_net boolean;
begin
  if v_user is null or coalesce(auth.jwt()->>'is_anonymous','false')='true' then
    raise exception 'NOT_AUTHORIZED' using errcode='42501';
  end if;
  select * into v_event from public.golf_tournaments where id=p_tournament_id and created_by=v_user;
  if not found then raise exception 'NOT_AUTHORIZED' using errcode='42501'; end if;
  select * into v_round from golfgag_tournament_internal.stroke_rounds where tournament_id=p_tournament_id;
  if not found or v_event.status is distinct from 'completed' or v_round.closed_at is null then
    raise exception 'RESULTS_NOT_READY';
  end if;
  v_holes := cardinality(v_round.pars);
  v_net := v_event.scoring_method='net';

  return (
    with totals as (
      select c.user_id,coalesce(nullif(btrim(p.nickname),''),'ผู้เล่น Golfgag') as nickname,c.playing_handicap,
        (select count(*)::integer from unnest(c.strokes) x(n) where x.n is not null) as holes_played,
        (select coalesce(sum(x.n),0)::integer from unnest(c.strokes) x(n)) as gross
      from golfgag_tournament_internal.stroke_cards c left join public.profiles p on p.id=c.user_id
      where c.tournament_id=p_tournament_id
    ), ranks as (
      select user_id,rank() over (order by case when v_net then gross-playing_handicap else gross end) as place
      from totals where holes_played=v_holes and (not v_net or playing_handicap is not null)
    ), event_par as (
      select sum(x.n) as par from unnest(v_round.pars) x(n)
    )
    select jsonb_build_object(
      'name',v_event.tournament_name,'tournament_date',v_event.tournament_date,'holes',v_holes,
      'published',v_round.results_published_at is not null,'mode',case when v_net then 'net' else 'gross' end,
      'rows',coalesce((select jsonb_agg(jsonb_build_object(
        'place',r.place,'nickname',t.nickname,'holes_played',t.holes_played,
        'gross',case when r.place is not null then t.gross end,
        'playing_handicap',case when v_net then t.playing_handicap end,
        'net',case when v_net and r.place is not null then t.gross-t.playing_handicap end,
        'to_par',case when r.place is not null then t.gross-(select par from event_par)-case when v_net then t.playing_handicap else 0 end end
      ) order by r.place nulls last,t.holes_played desc,t.nickname,t.user_id)
      from totals t left join ranks r using(user_id)),'[]'::jsonb)
    )
  );
end;
$$;

