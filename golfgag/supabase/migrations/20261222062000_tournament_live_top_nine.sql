-- Add a compact live snapshot without changing legacy rows or final placement.
-- Only live System 36 estimates allowance and Net from recorded holes.
CREATE OR REPLACE FUNCTION golfgag_tournament_internal.get_golf_tournament_gross_leaderboard(p_tournament_id uuid, p_offset integer DEFAULT 0)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_user uuid := auth.uid();
  v_event public.golf_tournaments%rowtype;
  v_round golfgag_tournament_internal.stroke_rounds%rowtype;
  v_owner boolean;
  v_holes integer;
  v_live boolean;
  v_net boolean;
  v_points boolean;
  v_system36_progress boolean;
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

  v_system36_progress := v_live and v_event.scoring_method='system_36';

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
        score.holes_played,score.gross,score.to_par,score.live_allowance,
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
          coalesce(sum(x.n-v_round.pars[x.i::integer]),0)::integer as to_par,
          sum(case when v_system36_progress and x.n>0 then greatest(0,least(2,x.n-v_round.pars[x.i::integer])) end)::integer as live_allowance
        from unnest(c.strokes) with ordinality x(n,i) where x.n is not null
      ) score
      where c.tournament_id=p_tournament_id
    ), ranked as (
      select user_id,rank() over (order by case when v_points then -points when v_net then gross-playing_handicap when v_live then to_par else gross end) as place
      from totals where case when v_net then holes_played=v_holes and playing_handicap is not null
        when v_live and not v_points then holes_played>0 else holes_played=v_holes end
    ), visible as (
      select t.user_id,t.nickname,t.holes_played,r.place,
        case when v_system36_progress and t.holes_played between 1 and v_holes-1 and not t.has_pickup then t.gross end as live_gross,
        case when v_system36_progress and t.holes_played between 1 and v_holes-1 and not t.has_pickup then t.to_par end as live_to_par,
        case when r.place is not null and not t.has_pickup then t.gross end as gross,
        case when r.place is not null and not t.has_pickup then t.to_par-case when v_net then t.playing_handicap else 0 end end as to_par,
        case when v_net and r.place is not null then t.gross-t.playing_handicap end as net,
        case when v_event.scoring_method in ('system_36','double_peoria') and r.place is not null then t.playing_handicap end as system_36_allowance,
        case when r.place is not null then t.points end as points
      from totals t left join ranked r using (user_id)
      where v_owner or r.place is not null
        or (v_system36_progress and t.holes_played between 1 and v_holes-1 and not t.has_pickup)
    ), live_scores as (
      select t.user_id,t.nickname,t.holes_played,v.place,
        case when v_system36_progress then
          case when t.live_allowance is not null and not t.has_pickup then t.gross end
        else v.gross end as gross,
        case when v_system36_progress then
          case when t.live_allowance is not null and not t.has_pickup then t.to_par-t.live_allowance end
        else v.to_par end as to_par,
        case when v_system36_progress then
          case when t.live_allowance is not null and not t.has_pickup then t.gross-t.live_allowance end
        else v.net end as net,
        case when v_system36_progress then
          case when not t.has_pickup then t.live_allowance end
        else v.system_36_allowance end as system_36_allowance,
        v.points
      from totals t left join visible v using (user_id)
      where v_live and coalesce(p_offset,0)=0 and (v.place is not null
        or (v_system36_progress and t.live_allowance is not null and not t.has_pickup) or t.user_id=v_user)
    ), live_ranked as (
      select l.*,
        case when v_system36_progress then
          case when l.to_par is not null then rank() over (order by l.to_par nulls last) end
        else l.place end as live_place
      from live_scores l
    ), live_entries as (
      select l.user_id,l.live_place,l.holes_played,l.nickname,jsonb_build_object(
        'place',l.live_place,'gross',l.gross,'to_par',l.to_par,'net',l.net,'system_36_allowance',l.system_36_allowance,
        'points',l.points,'nickname',l.nickname,'holes_played',l.holes_played,'is_me',l.user_id=v_user
      ) as entry from live_ranked l
    ), live_top as (
      select * from live_entries where live_place is not null
      order by live_place,holes_played desc,nickname,user_id limit 9
    ), page as (
      select * from visible
      order by place nulls last,holes_played desc,nickname,user_id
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
      'row_count',(select count(*) from visible),
      'live_top',case when v_live and coalesce(p_offset,0)=0 then
        coalesce((select jsonb_agg(entry order by live_place,holes_played desc,nickname,user_id) from live_top),'[]'::jsonb) end,
      'live_me',(select entry from live_entries where user_id=v_user),
      'rows',coalesce((select jsonb_agg(jsonb_build_object(
        'place',p.place,'points',p.points,'gross',p.gross,'live_gross',p.live_gross,'live_to_par',p.live_to_par,'net',p.net,'system_36_allowance',p.system_36_allowance,'to_par',p.to_par,'nickname',p.nickname,'holes_played',p.holes_played,'is_me',p.user_id=v_user
      ) order by p.place nulls last,p.holes_played desc,p.nickname,p.user_id) from page p),'[]'::jsonb)
    )
  );
end;
$function$;

