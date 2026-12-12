-- Zero in a Stableford card is the explicit pickup marker; NULL is still not entered.
alter table golfgag_tournament_internal.stroke_amendments
  drop constraint stroke_amendments_previous_strokes_check,
  drop constraint stroke_amendments_new_strokes_check,
  add constraint stroke_amendments_previous_strokes_check check (previous_strokes between 0 and 30),
  add constraint stroke_amendments_new_strokes_check check (new_strokes between 0 and 30);

-- Immutable draw belongs to the private round, not event metadata. No public read of the round row.
alter table golfgag_tournament_internal.stroke_rounds
  add column peoria_holes integer[] check (peoria_holes is null or cardinality(peoria_holes)=12);

create function golfgag_tournament_internal.stableford_gross_points(p_pars integer[], p_strokes integer[])
returns integer language sql immutable strict set search_path = ''
as $$
  select coalesce(sum(greatest(0,case when x.strokes>0 then x.par+2-x.strokes else 0 end)),0)::integer
  from unnest(p_pars,p_strokes) x(par,strokes);
$$;
revoke all on function golfgag_tournament_internal.stableford_gross_points(integer[],integer[]) from public, anon, authenticated;

-- For each nine exclude exactly one randomly chosen par-3, par-4 and par-5.
-- The remaining twelve holes are scaled to 18 holes; allowance is 80% of the excess over course par.
create function golfgag_tournament_internal.double_peoria_allowance(p_pars integer[], p_strokes integer[], p_holes integer[])
returns integer language sql immutable strict set search_path = ''
as $$
  select case when cardinality(p_pars)=18 and cardinality(p_strokes)=18
    and cardinality(p_holes)=12 and array_position(p_strokes,null) is null and count(*)=12 then
    round((sum(p_strokes[h])::numeric*1.5 - (select sum(par) from unnest(p_pars) par))*0.8)::integer end
  from unnest(p_holes) h;
$$;
revoke all on function golfgag_tournament_internal.double_peoria_allowance(integer[],integer[],integer[]) from public, anon, authenticated;

create or replace function golfgag_tournament_internal.set_golf_tournament_stroke_round(p_tournament_id uuid, p_close boolean)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_event public.golf_tournaments%rowtype;
  v_round golfgag_tournament_internal.stroke_rounds%rowtype;
  v_pars integer[];
  v_peoria_holes integer[];
  v_now timestamptz;
begin
  if v_user is null or coalesce(auth.jwt()->>'is_anonymous','false')='true' then
    raise exception 'NOT_AUTHORIZED' using errcode='42501';
  end if;
  if p_close is null then raise exception 'INVALID_STATE'; end if;
  select * into v_event from public.golf_tournaments where id = p_tournament_id and created_by = v_user for update;
  if not found then raise exception 'NOT_AUTHORIZED' using errcode='42501'; end if;
  if v_event.competition_type is distinct from 'individual' or not coalesce(
    (v_event.competition_format='stroke_play' and v_event.scoring_method in ('gross','net','system_36','double_peoria'))
    or (v_event.competition_format='stableford' and v_event.scoring_method='stableford'),false)
    then raise exception 'UNSUPPORTED_FORMAT'; end if;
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
    if v_event.scoring_method='system_36' and cardinality(v_pars)<>18 then
      raise exception 'SYSTEM_36_REQUIRES_18';
    end if;
    if v_event.scoring_method='double_peoria' then
      if cardinality(v_pars)<>18 then raise exception 'DOUBLE_PEORIA_LAYOUT'; end if;
      with excluded as (
        select distinct on ((h-1)/9,v_pars[h]) h
        from generate_series(1,18) h where v_pars[h] in (3,4,5)
        order by (h-1)/9,v_pars[h],random()
      )
      select array_agg(h order by h) into v_peoria_holes from generate_series(1,18) h
      where h not in (select excluded.h from excluded);
      if cardinality(v_peoria_holes)<>12 then raise exception 'DOUBLE_PEORIA_LAYOUT'; end if;
    end if;
    if v_event.scoring_method='net' and exists (
      select 1 from public.golf_tournament_registrations r
      where r.tournament_id=p_tournament_id and r.checked_in_at is not null and r.flight_number is not null
        and r.playing_handicap is null
    ) then raise exception 'MISSING_PLAYING_HANDICAPS'; end if;
    insert into golfgag_tournament_internal.stroke_rounds (tournament_id,pars,started_at,closed_at,peoria_holes)
    values (p_tournament_id,v_pars,v_now,null,v_peoria_holes);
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
  if v_event.scoring_method='system_36' then
    v_handicap := golfgag_tournament_internal.system_36_allowance(v_round.pars,v_card);
  elsif v_event.scoring_method='double_peoria' and v_round.closed_at is not null
    and (v_owner or v_round.results_published_at is not null) then
    v_handicap := golfgag_tournament_internal.double_peoria_allowance(v_round.pars,v_card,v_round.peoria_holes);
  end if;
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
    'scoring_method',v_event.scoring_method,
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
  v_points boolean;
begin
  if v_user is null or coalesce(auth.jwt()->>'is_anonymous','false')='true' then return null; end if;
  select * into v_event from public.golf_tournaments where id=p_tournament_id and status in ('in_progress','completed');
  if not found then return null; end if;
  select * into v_round from golfgag_tournament_internal.stroke_rounds where tournament_id=p_tournament_id;
  if not found then return null; end if;
  v_owner := v_event.created_by = v_user;
  v_holes := cardinality(v_round.pars);
  v_net := v_event.scoring_method in ('net','system_36','double_peoria');
  v_points := v_event.scoring_method='stableford';
  -- Do not leak the secret draw by exposing Net or aggregate scores while play is open.
  if v_event.scoring_method='double_peoria' and v_round.closed_at is null then return null; end if;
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
        score.holes_played,score.gross,score.to_par,
        case when v_event.scoring_method='system_36'
          then golfgag_tournament_internal.system_36_allowance(v_round.pars,c.strokes)
          when v_event.scoring_method='double_peoria'
          then golfgag_tournament_internal.double_peoria_allowance(v_round.pars,c.strokes,v_round.peoria_holes)
          else c.playing_handicap end as playing_handicap,
        case when v_points then golfgag_tournament_internal.stableford_gross_points(v_round.pars,c.strokes) end as points,
        array_position(c.strokes,0) is not null as has_pickup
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
      select user_id,rank() over (order by case when v_points then -points when v_net then gross-playing_handicap when v_live then to_par else gross end) as place
      from totals where case when v_net then holes_played=v_holes and playing_handicap is not null
        when v_live and not v_points then holes_played>0 else holes_played=v_holes end
    ), page as (
      select t.user_id,t.nickname,t.holes_played,r.place,
        case when r.place is not null and not t.has_pickup then t.gross end as gross,
        case when r.place is not null and not t.has_pickup then t.to_par-case when v_net then t.playing_handicap else 0 end end as to_par,
        case when v_net and r.place is not null then t.gross-t.playing_handicap end as net,
        case when v_event.scoring_method in ('system_36','double_peoria') and r.place is not null then t.playing_handicap end as system_36_allowance,
        case when r.place is not null then t.points end as points
      from totals t left join ranked r using (user_id)
      where v_owner or r.place is not null
      order by r.place nulls last,t.holes_played desc,t.nickname,t.user_id
      offset greatest(coalesce(p_offset,0),0) limit 25
    )
    select jsonb_build_object(
      'peoria_holes',case when v_event.scoring_method='double_peoria' then v_round.peoria_holes end,
      'live', v_live, 'mode', v_event.scoring_method,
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
        'place',p.place,'points',p.points,'gross',p.gross,'net',p.net,'system_36_allowance',p.system_36_allowance,'to_par',p.to_par,'nickname',p.nickname,'holes_played',p.holes_played,'is_me',p.user_id=v_user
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
  v_points boolean;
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
  v_net := v_event.scoring_method in ('net','system_36','double_peoria');
  v_points := v_event.scoring_method='stableford';

  return (
    with totals as (
      select c.user_id,coalesce(nullif(btrim(p.nickname),''),'ผู้เล่น Golfgag') as nickname,
        case when v_event.scoring_method='system_36'
          then golfgag_tournament_internal.system_36_allowance(v_round.pars,c.strokes)
          when v_event.scoring_method='double_peoria'
          then golfgag_tournament_internal.double_peoria_allowance(v_round.pars,c.strokes,v_round.peoria_holes)
          else c.playing_handicap end as playing_handicap,
        case when v_points then golfgag_tournament_internal.stableford_gross_points(v_round.pars,c.strokes) end as points,
        array_position(c.strokes,0) is not null as has_pickup,
        (select count(*)::integer from unnest(c.strokes) x(n) where x.n is not null) as holes_played,
        (select coalesce(sum(x.n),0)::integer from unnest(c.strokes) x(n)) as gross
      from golfgag_tournament_internal.stroke_cards c left join public.profiles p on p.id=c.user_id
      where c.tournament_id=p_tournament_id
    ), ranks as (
      select user_id,rank() over (order by case when v_points then -points when v_net then gross-playing_handicap else gross end) as place
      from totals where holes_played=v_holes and (not v_net or playing_handicap is not null)
    ), event_par as (
      select sum(x.n) as par from unnest(v_round.pars) x(n)
    )
    select jsonb_build_object(
      'name',v_event.tournament_name,'tournament_date',v_event.tournament_date,'holes',v_holes,
      'published',v_round.results_published_at is not null,'mode',v_event.scoring_method,
      'rows',coalesce((select jsonb_agg(jsonb_build_object(
        'place',r.place,'points',case when r.place is not null then t.points end,'nickname',t.nickname,'holes_played',t.holes_played,
        'gross',case when r.place is not null and not t.has_pickup then t.gross end,
        'playing_handicap',case when v_net then t.playing_handicap end,
        'net',case when v_net and r.place is not null then t.gross-t.playing_handicap end,
        'to_par',case when r.place is not null and not t.has_pickup then t.gross-(select par from event_par)-case when v_net then t.playing_handicap else 0 end end
      ) order by r.place nulls last,t.holes_played desc,t.nickname,t.user_id)
      from totals t left join ranks r using(user_id)),'[]'::jsonb)
    )
  );
end;
$$;

create or replace function golfgag_tournament_internal.save_golf_tournament_stroke(
  p_tournament_id uuid,p_hole integer,p_expected integer,p_strokes integer
)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_status text;
  v_scoring text;
  v_card integer[];
  v_submitted timestamptz;
begin
  if v_user is null or coalesce(auth.jwt()->>'is_anonymous','false')='true' then
    raise exception 'NOT_AUTHORIZED' using errcode='42501';
  end if;
  if p_hole is null or (p_strokes is not null and p_strokes not between 0 and 30) then
    raise exception 'INVALID_STROKES';
  end if;
  -- Scorecards may write concurrently; start and close take an exclusive event lock.
  select status,scoring_method into v_status,v_scoring from public.golf_tournaments where id=p_tournament_id for key share;
  select strokes,submitted_at into v_card,v_submitted from golfgag_tournament_internal.stroke_cards
  where tournament_id=p_tournament_id and user_id=v_user for update;
  if not found then raise exception 'NOT_AUTHORIZED' using errcode='42501'; end if;
  if v_status is distinct from 'in_progress' or not exists (
    select 1 from golfgag_tournament_internal.stroke_rounds where tournament_id=p_tournament_id and closed_at is null) then
    raise exception 'ROUND_CLOSED';
  end if;
  if p_strokes=0 and v_scoring is distinct from 'stableford' then raise exception 'INVALID_STROKES'; end if;
  if v_submitted is not null then raise exception 'CARD_SUBMITTED'; end if;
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

create or replace function golfgag_tournament_internal.amend_golf_tournament_stroke(
  p_tournament_id uuid,p_review_key uuid,p_hole integer,p_expected integer,p_strokes integer,p_reason text
)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_event public.golf_tournaments%rowtype;
  v_round golfgag_tournament_internal.stroke_rounds%rowtype;
  v_card golfgag_tournament_internal.stroke_cards%rowtype;
  v_reason text := btrim(p_reason);
begin
  if v_user is null or coalesce(auth.jwt()->>'is_anonymous','false')='true' then
    raise exception 'NOT_AUTHORIZED' using errcode='42501';
  end if;
  -- Use the same exclusive lock as results publication.
  select * into v_event from public.golf_tournaments where id=p_tournament_id and created_by=v_user for update;
  if not found then raise exception 'NOT_AUTHORIZED' using errcode='42501'; end if;
  select * into v_round from golfgag_tournament_internal.stroke_rounds where tournament_id=p_tournament_id;
  if not found or v_event.status is distinct from 'completed' or v_round.closed_at is null then
    raise exception 'ROUND_NOT_CLOSED';
  end if;
  if v_round.results_published_at is not null then raise exception 'RESULTS_PUBLISHED'; end if;
  if v_reason is null or char_length(v_reason) not between 3 and 200 then raise exception 'REASON_REQUIRED'; end if;
  if p_hole is null or p_hole not between 1 and cardinality(v_round.pars)
    or (p_strokes is not null and p_strokes not between 0 and 30 or (p_strokes=0 and v_event.scoring_method is distinct from 'stableford')) then raise exception 'INVALID_STROKES'; end if;
  select * into v_card from golfgag_tournament_internal.stroke_cards
  where tournament_id=p_tournament_id and review_key=p_review_key for update;
  if not found then raise exception 'CARD_NOT_FOUND'; end if;
  if v_card.strokes[p_hole] is distinct from p_expected then raise exception 'SCORE_CHANGED'; end if;
  if v_card.strokes[p_hole] is not distinct from p_strokes then raise exception 'NO_CHANGE'; end if;

  update golfgag_tournament_internal.stroke_cards set strokes[p_hole]=p_strokes
    where tournament_id=p_tournament_id and review_key=p_review_key;
  insert into golfgag_tournament_internal.stroke_amendments
    (review_key,editor_user_id,hole,previous_strokes,new_strokes,reason,changed_at)
  values (p_review_key,v_user,p_hole,p_expected,p_strokes,v_reason,pg_catalog.clock_timestamp());
  return golfgag_tournament_internal.get_golf_tournament_stroke_review(p_tournament_id,p_review_key,0);
end;
$$;

