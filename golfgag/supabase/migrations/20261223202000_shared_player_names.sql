-- Shared name policy: nickname (first name); never use the surname column.
-- Keep profile/legal names, existing scorecards and player identities untouched.
-- Pure formatter (no data lookup) used by established authorized read paths.
create function public.golfgag_shared_name(p_nickname text, p_first_name text)
returns text language sql immutable security invoker set search_path = '' as $$
  select case
    when nullif(btrim(p_nickname),'') is null then nullif(btrim(p_first_name),'')
    when nullif(btrim(p_first_name),'') is null or lower(btrim(p_nickname))=lower(btrim(p_first_name)) then btrim(p_nickname)
    else btrim(p_nickname)||' ('||btrim(p_first_name)||')' end;
$$;
revoke all on function public.golfgag_shared_name(text,text) from public, anon, authenticated;
grant execute on function public.golfgag_shared_name(text,text) to authenticated, service_role;

-- The legacy full_name response field now contains only the first name for
-- older clients. Authorize by group membership; include former round players
-- only where their historical cards already belong to this same group.
create schema if not exists golfgag_names_internal;
revoke all on schema golfgag_names_internal from public, anon, authenticated;
grant usage on schema golfgag_names_internal to authenticated, service_role;

create function golfgag_names_internal.get_group_player_names(p_group_id uuid)
returns table(user_id uuid,nickname text,full_name text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null or coalesce(auth.jwt()->>'is_anonymous','false')='true'
    or not exists(select 1 from public.golf_group_members m
      where m.group_id=p_group_id and m.user_id=auth.uid()) then
    raise exception 'GROUP_NAMES_FORBIDDEN' using errcode='42501';
  end if;
  return query
  with visible_users as (
    select gm.user_id from public.golf_group_members gm where gm.group_id=p_group_id
    union
    select rp.user_id from public.golf_round_players rp
    join public.golf_rounds r on r.id=rp.round_id
    where r.group_id=p_group_id and rp.user_id is not null
  )
  select u.user_id,nullif(btrim(p.nickname),''),nullif(btrim(p.first_name),'')
  from visible_users u left join public.profiles p on p.id=u.user_id;
end;
$$;
revoke all on function golfgag_names_internal.get_group_player_names(uuid) from public, anon, authenticated;
grant execute on function golfgag_names_internal.get_group_player_names(uuid) to authenticated, service_role;
create or replace function public.get_group_player_names(p_group_id uuid)
returns table(user_id uuid,nickname text,full_name text)
language sql stable security invoker set search_path = '' as $$
  select * from golfgag_names_internal.get_group_player_names(p_group_id);
$$;
revoke all on function public.get_group_player_names(uuid) from public, anon, authenticated;
grant execute on function public.get_group_player_names(uuid) to authenticated, service_role;

-- golfgag_exp_internal.get_experience: retain original function and grants; update visible labels.
CREATE OR REPLACE FUNCTION golfgag_exp_internal.get_experience(p_group_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_user uuid := auth.uid();
begin
  if v_user is null or coalesce(auth.jwt() ->> 'is_anonymous', 'false') = 'true'
  or (p_group_id is not null and not exists (
    select 1 from public.golf_group_members m
    where m.group_id = p_group_id and m.user_id = v_user
  )) then
    raise exception 'GOLF_EXP_FORBIDDEN' using errcode = '42501';
  end if;
  return (
    with members as materialized (
      select distinct on (m.user_id) m.user_id,
        coalesce(public.golfgag_shared_name(p.nickname,p.first_name),'สมาชิกก๊วน') as player_name
      from public.golf_group_members m
      left join public.profiles p on p.id=m.user_id
      where m.group_id = p_group_id and m.user_id is not null
      order by m.user_id,m.id
    ), users as materialized (
      select user_id from members union select v_user
    ), group_players as materialized (
      select distinct on (p.user_id,p.round_id) p.user_id,p.round_id,p.id
      from users u join public.golf_round_players p on p.user_id=u.user_id
      order by p.user_id,p.round_id,p.id
    ), group_rounds as materialized (
      select r.id,r.hole_count,r.closed_hole_pars,r.golf_course_layout_id
      from public.golf_rounds r
      where r.hole_count in (9,18) and exists (select 1 from group_players p where p.round_id=r.id)
    ), pars as materialized (
      select r.id, r.hole_count, coalesce(r.closed_hole_pars,l.pars,
        case when fallback.hole_count=r.hole_count then fallback.hole_pars end) as hole_pars
      from group_rounds r
      left join lateral (
        select array_agg(c.hole_pars[h.n] order by rl.play_order,h.n) as pars
        from public.golf_round_layouts rl join public.golf_course_layouts c on c.id=rl.golf_course_layout_id
        cross join lateral generate_series(1,c.hole_count) h(n)
        where rl.round_id=r.id and r.closed_hole_pars is null
      ) l on true
      left join public.golf_course_layouts fallback on fallback.id=r.golf_course_layout_id
    ), group_cards as (
      select p.user_id,p.round_id, r.hole_count,
        greatest(0, 2*r.hole_count + sum(golfgag_exp_internal.hole_exp_units(s.strokes,r.hole_pars[s.hole_number]))) as units
      from group_players p join pars r on r.id=p.round_id
      join public.golf_round_scores s on s.round_id=p.round_id and s.player_id=p.id
      where s.hole_number between 1 and r.hole_count and s.strokes>0
      group by p.user_id,p.round_id,r.hole_count
      having count(*)=r.hole_count and count(distinct s.hole_number)=r.hole_count
    ), casual_players as materialized (
      select r.user_id,r.id,r.hole_count,r.hole_pars,p.id as player_id
      from users u join public.casual_rounds r on r.user_id=u.user_id
      join lateral (
        select p.id from public.casual_round_players p
        where p.round_id=r.id and p.is_me is true
        order by p.sort_order,p.id limit 1
      ) p on true
      where r.hole_count in (9,18)
    ), casual_cards as (
      select r.user_id,r.id as round_id,r.hole_count,
        greatest(0,2*r.hole_count+sum(golfgag_exp_internal.hole_exp_units(s.strokes,
          case when r.hole_pars->>(s.hole_number-1) in ('3','4','5','6')
               then (r.hole_pars->>(s.hole_number-1))::integer end))) as units
      from casual_players r
      join public.casual_round_scores s on s.round_id=r.id and s.player_id=r.player_id
      where s.hole_number between 1 and r.hole_count and s.strokes>0
      group by r.user_id,r.id,r.hole_count
      having count(*)=r.hole_count and count(distinct s.hole_number)=r.hole_count
    ), cards as (
      select user_id,units from group_cards
      union all select user_id,units from casual_cards
    ), totals as (
      select u.user_id,coalesce(sum(c.units),0)/2.0 as exp,count(c.user_id) as completed_rounds
      from users u left join cards c on c.user_id=u.user_id group by u.user_id
    ), ranked as (
      select rank() over (order by t.exp desc) as position,m.player_name,t.exp,m.user_id=v_user as is_me
      from members m join totals t on t.user_id=m.user_id
    )
    select jsonb_build_object(
      'me',(select jsonb_build_object('exp',exp,'completed_rounds',completed_rounds) from totals where user_id=v_user),
      'members',coalesce((select jsonb_agg(to_jsonb(r) order by r.position,r.player_name,r.is_me desc) from ranked r),'[]'::jsonb)
    )
  );
end;
$function$;

-- golfgag_tournament_internal.export_golf_tournament_gross_results: retain original function and grants; update visible labels.
CREATE OR REPLACE FUNCTION golfgag_tournament_internal.export_golf_tournament_gross_results(p_tournament_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
      select c.user_id,coalesce(public.golfgag_shared_name(p.nickname,p.first_name),'ผู้เล่น Golfgag') as nickname,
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
$function$;

-- golfgag_tournament_internal.get_golf_tournament_check_in: retain original function and grants; update visible labels.
CREATE OR REPLACE FUNCTION golfgag_tournament_internal.get_golf_tournament_check_in(p_tournament_id uuid, p_offset integer DEFAULT 0)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
          coalesce(public.golfgag_shared_name(names.nickname,names.full_name),'สมาชิก Golfgag') as display_name
        from public.golf_tournament_registrations r
        left join public.profiles p on p.id = r.user_id
        cross join lateral (
          select nullif(concat_ws(' ', nullif(btrim(p.first_name), '')), '') as full_name,
            nullif(btrim(p.nickname),'') as nickname
        ) names
        where r.tournament_id = v_event.id
        order by r.registered_at, r.check_in_key
        offset greatest(coalesce(p_offset, 0), 0) limit 30
      ) person
    ), '[]'::jsonb)
  );
end;
$function$;

-- golfgag_tournament_internal.get_golf_tournament_custom_results: retain original function and grants; update visible labels.
CREATE OR REPLACE FUNCTION golfgag_tournament_internal.get_golf_tournament_custom_results(p_event uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  who uuid := auth.uid();
  ev public.golf_tournaments%rowtype;
  cfg golfgag_tournament_internal.custom_result_settings%rowtype;
  is_owner boolean;
begin
  if who is null or coalesce(auth.jwt()->>'is_anonymous','false')='true' then return null; end if;
  select * into ev from public.golf_tournaments where id=p_event and competition_format='custom' and scoring_method='custom' and status<>'cancelled';
  if ev.id is null then return null; end if;
  is_owner := ev.created_by=who;
  if not is_owner and not exists(select 1 from public.golf_tournament_registrations r where r.tournament_id=p_event and r.user_id=who) then return null; end if;
  select * into cfg from golfgag_tournament_internal.custom_result_settings where tournament_id=p_event;
  return jsonb_build_object(
    'team',ev.competition_type='team',
    'rules',cfg.rule_text,'high_wins',coalesce(cfg.high_wins,true),
    'version',case when is_owner then coalesce(cfg.version,0) end,
    'published',cfg.published_at is not null,
    'can_enter', is_owner and ev.status in ('registration_open','registration_closed','in_progress') and ev.tournament_date<=(now() at time zone 'Asia/Bangkok')::date,
    'roster',case when is_owner and ev.competition_type='individual' then (
      select coalesce(jsonb_agg(jsonb_build_object('key',r.check_in_key,'name',coalesce(public.golfgag_shared_name(p.nickname,p.first_name),'สมาชิก Golfgag')) order by p.nickname,r.check_in_key),'[]'::jsonb)
      from public.golf_tournament_registrations r left join public.profiles p on p.id=r.user_id
      where r.tournament_id=p_event and r.checked_in_at is not null
    ) else '[]'::jsonb end,
    'rows',case when is_owner or cfg.published_at is not null then coalesce((
      select jsonb_agg(jsonb_build_object('key',case when is_owner then v.key end,'player_key',case when is_owner then v.player_key end,
        'name',v.name,'score',v.score,'place',v.place) order by v.place,v.name,v.key)
      from (
        select e.key,e.player_key,coalesce(e.team_label,public.golfgag_shared_name(p.nickname,p.first_name),'สมาชิก Golfgag') as name,e.score,
          rank() over(order by case when cfg.high_wins then -e.score else e.score end) as place
        from golfgag_tournament_internal.custom_result_entries e
        left join public.golf_tournament_registrations r on r.check_in_key=e.player_key and r.tournament_id=p_event
        left join public.profiles p on p.id=r.user_id
        where e.tournament_id=p_event
      ) v
    ),'[]'::jsonb) else '[]'::jsonb end);
end;
$function$;

-- golfgag_tournament_internal.get_golf_tournament_gross_leaderboard: retain original function and grants; update visible labels.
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
      select c.user_id, coalesce(public.golfgag_shared_name(p.nickname,p.first_name),'ผู้เล่น Golfgag') as nickname,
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

-- golfgag_tournament_internal.get_golf_tournament_matches: retain original function and grants; update visible labels.
CREATE OR REPLACE FUNCTION golfgag_tournament_internal.get_golf_tournament_matches(p_tournament_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_event public.golf_tournaments%rowtype;
  v_user uuid := auth.uid();
  v_owner boolean;
begin
  if v_user is null or coalesce(auth.jwt()->>'is_anonymous','false')='true' then return null; end if;
  select * into v_event from public.golf_tournaments t where t.id=p_tournament_id
    and t.competition_type in ('individual','team') and t.competition_format='match_play' and t.scoring_method='match_play'
    and t.status in ('registration_open','registration_closed','in_progress','completed');
  if not found then return null; end if;
  v_owner := v_event.created_by=v_user;
  if not v_owner and not exists(select 1 from public.golf_tournament_registrations where tournament_id=p_tournament_id and user_id=v_user) then
    return null;
  end if;
  return jsonb_build_object(
    'status',v_event.status,'owner',v_owner,'team_size',case when v_event.competition_type='team' then coalesce((to_jsonb(v_event)->>'team_size')::integer,0) else 1 end,
    'course_holes',(select coalesce(sum(hole_count),0) from public.golf_tournament_layouts where tournament_id=p_tournament_id),
    'players',case when v_owner and v_event.status in ('registration_open','registration_closed') then coalesce((
      select jsonb_agg(jsonb_build_object('key',r.check_in_key,'name',coalesce(public.golfgag_shared_name(p.nickname,p.first_name),'ผู้เล่น Golfgag'))
        order by p.nickname,r.check_in_key)
      from public.golf_tournament_registrations r left join public.profiles p on p.id=r.user_id
      where r.tournament_id=p_tournament_id and r.checked_in_at is not null and not exists (
        select 1 from golfgag_tournament_internal.match_players mp where mp.tournament_id=p_tournament_id and mp.user_id=r.user_id)
    ),'[]'::jsonb) else '[]'::jsonb end,
    'matches',coalesce((
      select jsonb_agg(jsonb_build_object('id',m.id,'first_hole',m.first_hole,'holes',m.holes,'allow_draw',m.allow_draw,
        'outcomes',m.outcomes,'pending',m.pending,'proposed_by',m.proposed_by,'winner',m.winner,'finish',m.finish,
        'revision',m.revision,'side',me.side,'captain',coalesce(me.captain,false),
        'a',coalesce(m.name_a,public.golfgag_shared_name(pa.nickname,pa.first_name),'ผู้เล่น Golfgag'),
        'b',coalesce(m.name_b,public.golfgag_shared_name(pb.nickname,pb.first_name),'ผู้เล่น Golfgag'),
        'team_rule',m.team_rule,
        'members_a',case when m.name_a is not null then (
          select jsonb_agg(coalesce(public.golfgag_shared_name(p.nickname,p.first_name),'ผู้เล่น Golfgag') order by ma.captain desc,p.nickname nulls last)
          from golfgag_tournament_internal.match_players ma left join public.profiles p on p.id=ma.user_id
          where ma.match_id=m.id and ma.side=1) end,
        'members_b',case when m.name_b is not null then (
          select jsonb_agg(coalesce(public.golfgag_shared_name(p.nickname,p.first_name),'ผู้เล่น Golfgag') order by mb.captain desc,p.nickname nulls last)
          from golfgag_tournament_internal.match_players mb left join public.profiles p on p.id=mb.user_id
          where mb.match_id=m.id and mb.side=-1) end) order by a.match_id)
      from golfgag_tournament_internal.matches m
      join golfgag_tournament_internal.match_players a on a.match_id=m.id and a.side=1 and a.captain
      join golfgag_tournament_internal.match_players b on b.match_id=m.id and b.side=-1 and b.captain
      left join public.profiles pa on pa.id=a.user_id left join public.profiles pb on pb.id=b.user_id
      left join golfgag_tournament_internal.match_players me on me.match_id=m.id and me.user_id=v_user
      where m.tournament_id=p_tournament_id and (v_owner or v_event.status='completed'
        or (v_event.status='in_progress' and me.side is not null))
    ),'[]'::jsonb)
  );
end;
$function$;

-- golfgag_tournament_internal.get_golf_tournament_net_handicaps: retain original function and grants; update visible labels.
CREATE OR REPLACE FUNCTION golfgag_tournament_internal.get_golf_tournament_net_handicaps(p_tournament_id uuid, p_offset integer DEFAULT 0)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
        coalesce(public.golfgag_shared_name(p.nickname,p.first_name),'ผู้เล่น Golfgag') as nickname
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
$function$;

-- golfgag_tournament_internal.get_golf_tournament_pairings: retain original function and grants; update visible labels.
CREATE OR REPLACE FUNCTION golfgag_tournament_internal.get_golf_tournament_pairings(p_tournament_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
        'display_name', coalesce(public.golfgag_shared_name(names.nickname,names.full_name),'สมาชิก Golfgag')
      ) order by r.checked_in_at, r.check_in_key)
      from public.golf_tournament_registrations r
      left join public.profiles p on p.id = r.user_id
      cross join lateral (
        select nullif(concat_ws(' ', nullif(btrim(p.first_name), '')), '') as full_name,
          nullif(btrim(p.nickname),'') as nickname
      ) names
      where r.tournament_id = v_event.id and r.checked_in_at is not null
    ), '[]'::jsonb)
  );
end;
$function$;

-- golfgag_tournament_internal.get_golf_tournament_scorecard_progress: retain original function and grants; update visible labels.
CREATE OR REPLACE FUNCTION golfgag_tournament_internal.get_golf_tournament_scorecard_progress(p_tournament_id uuid, p_offset integer DEFAULT 0)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_user uuid := auth.uid();
  v_holes integer;
begin
  if v_user is null or coalesce(auth.jwt()->>'is_anonymous','false')='true' or not exists (
    select 1 from public.golf_tournaments t where t.id=p_tournament_id and t.created_by=v_user
  ) then raise exception 'NOT_AUTHORIZED' using errcode='42501'; end if;

  select cardinality(r.pars) into v_holes
  from golfgag_tournament_internal.stroke_rounds r
  join public.golf_tournaments t on t.id=r.tournament_id
  where r.tournament_id=p_tournament_id and t.status in ('in_progress','completed');
  if not found then return null; end if;

  return (
    with cards as (
      select c.user_id, coalesce(public.golfgag_shared_name(p.nickname,p.first_name),'ผู้เล่น Golfgag') as nickname,
        (select count(x.n)::integer from unnest(c.strokes) x(n)) as holes_played,
        c.submitted_at is not null as submitted
      from golfgag_tournament_internal.stroke_cards c
      left join public.profiles p on p.id=c.user_id
      where c.tournament_id=p_tournament_id
    ), page as (
      select cards.*,
        case when submitted then 4 when holes_played=v_holes then 1
             when holes_played=0 then 2 else 3 end as queue
      from cards
      order by queue,holes_played desc,nickname,user_id
      offset greatest(coalesce(p_offset,0),0) limit 25
    )
    select jsonb_build_object('holes',v_holes,'total',(select count(*) from cards),
      'complete',(select count(*) from cards where holes_played=v_holes),
      'submitted',(select count(*) from cards where submitted),
      'waiting',(select count(*) from cards where holes_played=v_holes and not submitted),
      'players',
      coalesce((select jsonb_agg(jsonb_build_object('nickname',nickname,'holes_played',holes_played,'submitted',submitted)
        order by queue,holes_played desc,nickname,user_id) from page),'[]'::jsonb))
  );
end;
$function$;

-- golfgag_tournament_internal.get_golf_tournament_stroke_pending_cards: retain original function and grants; update visible labels.
CREATE OR REPLACE FUNCTION golfgag_tournament_internal.get_golf_tournament_stroke_pending_cards(p_tournament_id uuid, p_offset integer DEFAULT 0)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_user uuid := auth.uid();
begin
  if v_user is null or coalesce(auth.jwt()->>'is_anonymous','false')='true' or not exists (
    select 1 from public.golf_tournaments where id=p_tournament_id and created_by=v_user) then
    raise exception 'NOT_AUTHORIZED' using errcode='42501';
  end if;
  return (
    with pending as (
      select c.user_id,coalesce(public.golfgag_shared_name(p.nickname,p.first_name),'ผู้เล่น Golfgag') as nickname
      from golfgag_tournament_internal.stroke_cards c
      left join public.profiles p on c.user_id=p.id
      where c.tournament_id=p_tournament_id and c.submitted_at is null and array_position(c.strokes,null) is null
    ), page as (
      select * from pending order by nickname,user_id offset greatest(coalesce(p_offset,0),0) limit 25
    )
    select jsonb_build_object('total',(select count(*) from pending),'names',
      coalesce((select jsonb_agg(nickname order by nickname,user_id) from page),'[]'::jsonb))
  );
end;
$function$;

-- golfgag_tournament_internal.get_golf_tournament_stroke_review: retain original function and grants; update visible labels.
CREATE OR REPLACE FUNCTION golfgag_tournament_internal.get_golf_tournament_stroke_review(p_tournament_id uuid, p_review_key uuid DEFAULT NULL::uuid, p_offset integer DEFAULT 0)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_user uuid := auth.uid();
  v_event public.golf_tournaments%rowtype;
  v_round golfgag_tournament_internal.stroke_rounds%rowtype;
  v_card golfgag_tournament_internal.stroke_cards%rowtype;
begin
  if v_user is null or coalesce(auth.jwt()->>'is_anonymous','false')='true' then
    raise exception 'NOT_AUTHORIZED' using errcode='42501';
  end if;
  select * into v_event from public.golf_tournaments where id=p_tournament_id and created_by=v_user;
  if not found then raise exception 'NOT_AUTHORIZED' using errcode='42501'; end if;
  select * into v_round from golfgag_tournament_internal.stroke_rounds where tournament_id=p_tournament_id;
  if not found or v_event.status is distinct from 'completed' or v_round.closed_at is null then return null; end if;
  if p_review_key is null then
    return jsonb_build_object(
      'published',v_round.results_published_at is not null,
      'player_count',(select count(*) from golfgag_tournament_internal.stroke_cards where tournament_id=p_tournament_id),
      'players',coalesce((
        select jsonb_agg(to_jsonb(z) order by z.name,z.review_key)
        from (
          select c.review_key,coalesce(public.golfgag_shared_name(p.nickname,p.first_name),'ผู้เล่น Golfgag') as name,
            (select count(*) from unnest(c.strokes) s(n) where s.n is not null) as played
          from golfgag_tournament_internal.stroke_cards c left join public.profiles p on p.id=c.user_id
          where c.tournament_id=p_tournament_id order by name,c.review_key
          offset greatest(coalesce(p_offset,0),0) limit 25
        ) z
      ),'[]'::jsonb),
      'holes',cardinality(v_round.pars)
    );
  end if;
  select * into v_card from golfgag_tournament_internal.stroke_cards
  where tournament_id=p_tournament_id and review_key=p_review_key;
  if not found then raise exception 'CARD_NOT_FOUND'; end if;
  return jsonb_build_object(
    'published',v_round.results_published_at is not null,
    'review_key',p_review_key,'pars',v_round.pars,'scores',v_card.strokes,
    'name',coalesce((select public.golfgag_shared_name(nickname,first_name) from public.profiles where id=v_card.user_id),'ผู้เล่น Golfgag'),
    'history',coalesce((
      select jsonb_agg(to_jsonb(h) order by h.amendment_id desc) from (
        select amendment_id,hole,previous_strokes,new_strokes,reason,changed_at
        from golfgag_tournament_internal.stroke_amendments where review_key=p_review_key
        order by amendment_id desc offset greatest(coalesce(p_offset,0),0) limit 20
      ) h
    ),'[]'::jsonb),
    'history_count',(select count(*) from golfgag_tournament_internal.stroke_amendments where review_key=p_review_key)
  );
end;
$function$;

-- golfgag_tournament_internal.get_my_golf_tournament_flight: retain original function and grants; update visible labels.
CREATE OR REPLACE FUNCTION golfgag_tournament_internal.get_my_golf_tournament_flight(p_tournament_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
      'nickname', coalesce(public.golfgag_shared_name(p.nickname,p.first_name), 'สมาชิก Golfgag'),
      'is_me', r.user_id = v_user
    ) order by (r.user_id = v_user) desc, r.checked_in_at, r.check_in_key)
    from public.golf_tournament_registrations r
    left join public.profiles p on p.id = r.user_id
    where r.tournament_id = p_tournament_id and r.flight_number = v_flight and r.checked_in_at is not null)
  );
end;
$function$;

-- golfgag_tournament_internal.list_golf_tournament_registrants: retain original function and grants; update visible labels.
CREATE OR REPLACE FUNCTION golfgag_tournament_internal.list_golf_tournament_registrants(p_tournament_id uuid, p_offset integer DEFAULT 0)
 RETURNS TABLE(display_name text, registered_at timestamp with time zone)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
    select coalesce(public.golfgag_shared_name(names.nickname,names.full_name),'สมาชิก Golfgag'),
      r.registered_at
    from public.golf_tournament_registrations r
    left join public.profiles p on p.id = r.user_id
    cross join lateral (
      select nullif(concat_ws(' ',
        nullif(btrim(p.first_name), '')
      ), '') as full_name,
        nullif(btrim(p.nickname),'') as nickname
    ) names
    where r.tournament_id = p_tournament_id
    order by r.registered_at, r.user_id
    offset greatest(coalesce(p_offset, 0), 0) limit 30;
end;
$function$;

-- golfgag_tournament_internal.team_scorecard_snapshot: retain original function and grants; update visible labels.
CREATE OR REPLACE FUNCTION golfgag_tournament_internal.team_scorecard_snapshot(p_event uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  u uuid:=auth.uid(); e public.golf_tournaments%rowtype; rr golfgag_tournament_internal.team_rounds%rowtype;
  own boolean; card jsonb; teams jsonb; player_list jsonb; results jsonb;
begin
  if u is null or coalesce(auth.jwt()->>'is_anonymous','false')='true' then return null; end if;
  select * into e from public.golf_tournaments where id=p_event and competition_type='team'
    and ((competition_format in ('scramble','four_ball','foursomes','stroke_play') and scoring_method in ('gross','net'))
      or (competition_format='stableford' and scoring_method='stableford')
      or (competition_format='stroke_play' and scoring_method in ('system_36','double_peoria')))
    and status in ('registration_open','registration_closed','in_progress','completed');
  if not found then return null; end if;
  own:=e.created_by=u;
  if not own and not exists (select 1 from public.golf_tournament_registrations where tournament_id=p_event and user_id=u) then return null; end if;
  select * into rr from golfgag_tournament_internal.team_rounds where tournament_id=p_event;

  if own or rr.started_at is not null then
    select jsonb_build_object('id',c.id,'name',c.name,'revision',c.revision,'holes',c.holes,
      'submitted',c.submitted_at is not null,'captain',c.member_ids[1]=u,
      'names',(select jsonb_agg(coalesce(public.golfgag_shared_name(p.nickname,p.first_name),'ผู้เล่น Golfgag') order by mem.pos)
        from unnest(c.member_ids) with ordinality mem(uid,pos) left join public.profiles p on p.id=mem.uid))
      into card from golfgag_tournament_internal.team_cards c where c.tournament_id=p_event and u=any(c.member_ids);
  end if;
  if own then
    if rr.started_at is null then
      select coalesce(jsonb_agg(jsonb_build_object('key',r.check_in_key,'name',coalesce(public.golfgag_shared_name(p.nickname,p.first_name),'ผู้เล่น Golfgag'))
        order by p.nickname,r.check_in_key),'[]'::jsonb) into player_list
        from public.golf_tournament_registrations r left join public.profiles p on p.id=r.user_id
        where r.tournament_id=p_event and r.checked_in_at is not null;
    end if;
    select coalesce(jsonb_agg(jsonb_build_object('id',c.id,'name',c.name,'revision',c.revision,'holes',c.holes,
      'handicaps',c.handicaps,'submitted',c.submitted_at is not null,
      'members',(select jsonb_agg(r.check_in_key order by m.pos) from unnest(c.member_ids) with ordinality m(uid,pos)
        left join public.golf_tournament_registrations r on r.user_id=m.uid and r.tournament_id=p_event),
      'names',(select jsonb_agg(coalesce(public.golfgag_shared_name(p.nickname,p.first_name),'ผู้เล่น Golfgag') order by m.pos)
        from unnest(c.member_ids) with ordinality m(uid,pos) left join public.profiles p on p.id=m.uid)
    ) order by c.name,c.id),'[]'::jsonb) into teams from golfgag_tournament_internal.team_cards c where c.tournament_id=p_event;
  end if;

  if rr.started_at is not null and (own or rr.published_at is not null)
    and (e.scoring_method<>'double_peoria' or rr.closed_at is not null) then
    with totals as (
      select c.id,c.name,c.submitted_at is not null as submitted,
        (select count(*) from jsonb_object_keys(c.holes)) as holes_played,
        sum(score.gross)::integer as gross,sum(score.points)::integer as points,
        case when e.competition_format='four_ball' and e.scoring_method='net' then sum(score.net)::integer
          when e.scoring_method='net' then sum(score.gross)::integer-c.handicaps[1]
          when e.scoring_method in ('system_36','double_peoria') then
            sum(score.gross)::integer-(select sum(
              case when e.scoring_method='system_36' then golfgag_tournament_internal.system_36_allowance(rr.pars,player.strokes)
                else golfgag_tournament_internal.double_peoria_allowance(rr.pars,player.strokes,rr.peoria_holes) end)
              from generate_subscripts(c.member_ids,1) member_index
              cross join lateral (select array_agg((c.holes->h::text->(member_index-1))::integer order by h) as strokes
                from generate_series(1,cardinality(rr.pars)) h) player
            )::integer
          else sum(score.gross)::integer end as net
      from golfgag_tournament_internal.team_cards c
      left join lateral (
        select case when e.competition_format='stroke_play' then sum(d.n) else min(d.n) end as gross,
          sum(case when d.n is null then 0 else greatest(0,2+rr.pars[h.k::integer]-d.n) end) as points,
          min(d.n-case when rr.stroke_indexes is null then 0 when c.handicaps[d.pos::integer]>=0 then
            c.handicaps[d.pos::integer]/cardinality(rr.pars) +
            case when rr.stroke_indexes[h.k::integer]<=c.handicaps[d.pos::integer]%cardinality(rr.pars) then 1 else 0 end
          else -((abs(c.handicaps[d.pos::integer])/cardinality(rr.pars)) +
            case when rr.stroke_indexes[h.k::integer]>cardinality(rr.pars)-(abs(c.handicaps[d.pos::integer])%cardinality(rr.pars)) then 1 else 0 end)
          end) as net
        from jsonb_each(c.holes) h(k,a)
        cross join lateral (
          select nullif(t.value #>> '{}','pickup')::integer as n,t.pos from jsonb_array_elements(h.a) with ordinality t(value,pos)
        ) d group by h.k
      ) score on true
      where c.tournament_id=p_event group by c.id
    ), ranks as (
      select id,rank() over(order by case when e.competition_format='stableford' then -points else net end) as place from totals where holes_played=cardinality(rr.pars) and submitted
    )
    select coalesce(jsonb_agg(jsonb_build_object('name',t.name,'holes_played',t.holes_played,'place',rk.place,
       'gross',case when rk.place is not null and e.competition_format<>'stableford' then t.gross end,
       'points',case when rk.place is not null and e.competition_format='stableford' then t.points end,
       'net',case when rk.place is not null and e.scoring_method in ('net','system_36','double_peoria') then t.net end)
       order by rk.place nulls last,t.name,t.id),'[]'::jsonb) into results
      from totals t left join ranks rk using(id) where own or rk.place is not null;
  end if;

  return jsonb_build_object('owner',own,'format',e.competition_format,'scoring',e.scoring_method,
    'size',e.team_size,'status',e.status,'pars',rr.pars,'players',player_list,'teams',teams,'card',card,
    'results',results,'published',rr.published_at is not null,
    'peoria_holes',case when rr.closed_at is not null and (own or rr.published_at is not null) then rr.peoria_holes end);
end;
$function$;

-- public.get_golf_group_ranking: retain original function and grants; update visible labels.
CREATE OR REPLACE FUNCTION public.get_golf_group_ranking(p_group_id uuid, p_holes integer, p_period text)
 RETURNS TABLE("position" bigint, player_name text, rounds_played bigint, average_gross numeric, best_gross bigint, is_me boolean)
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
declare
  v_user uuid := auth.uid();
  v_local_date date := (now() at time zone 'Asia/Bangkok')::date;
  v_start date;
  v_end date;
begin
  if v_user is null or coalesce(auth.jwt() ->> 'is_anonymous', 'false') = 'true'
    or not exists (select 1 from public.golf_group_members g where g.group_id = p_group_id and g.user_id = v_user) then
    raise exception 'GROUP_RANKING_FORBIDDEN' using errcode = '42501';
  end if;
  if p_holes is null or p_holes not in (9, 18) then
    raise exception 'GROUP_RANKING_INVALID_HOLE_COUNT' using errcode = '22023';
  end if;

  case p_period
    when 'all' then null;
    when 'month' then
      v_start := date_trunc('month', v_local_date::timestamp)::date;
      v_end := (v_start + interval '1 month')::date;
    when 'year' then
      v_start := date_trunc('year', v_local_date::timestamp)::date;
      v_end := (v_start + interval '1 year')::date;
    else
      raise exception 'GROUP_RANKING_INVALID_PERIOD' using errcode = '22023';
  end case;

  return query
    with cards as (
      select p.user_id, r.id, sum(s.strokes) as gross
      from public.golf_rounds r
      join public.golf_round_players p on p.round_id = r.id
      join public.golf_round_scores s on s.round_id = r.id and s.player_id = p.id
      where r.group_id = p_group_id and r.round_type = 'group' and r.hole_count = p_holes
        and (v_start is null or r.play_date >= v_start and r.play_date < v_end)
        and s.hole_number between 1 and p_holes and s.strokes > 0
      group by p.user_id, r.id
      having count(*) = p_holes and count(distinct s.hole_number) = p_holes
    ), aggregates as (
      select c.user_id, count(*) as played, round(avg(c.gross), 1) as avg_gross, min(c.gross) as low_gross
      from cards c group by c.user_id
    )
    select rank() over (order by a.avg_gross), coalesce(public.golfgag_shared_name(names.nickname,names.full_name),'สมาชิกก๊วน'),
           a.played, a.avg_gross, a.low_gross, a.user_id = v_user
    from aggregates a
    join public.golf_group_members g on g.group_id = p_group_id and g.user_id = a.user_id
    left join public.get_group_player_names(p_group_id) names on names.user_id=a.user_id
    order by a.avg_gross, a.played desc, names.nickname, names.full_name, a.user_id;
end;
$function$;

-- add_group_members_to_round: safe snapshot for future entries only.
CREATE OR REPLACE FUNCTION public.add_group_members_to_round()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  INSERT INTO public.golf_round_players (
    round_id,
    user_id,
    member_name
  )
  SELECT
    NEW.id,
    gm.user_id,
    coalesce(public.golfgag_shared_name(p.nickname,p.first_name),'ไม่ระบุชื่อ')
  FROM public.golf_group_members gm
    left join public.profiles p on p.id=gm.user_id
  WHERE gm.group_id = NEW.group_id
  ON CONFLICT (round_id, user_id) DO NOTHING;

  RETURN NEW;
END;
$function$;

-- manage_round_players: safe snapshot for future entries only.
CREATE OR REPLACE FUNCTION public.manage_round_players(p_round_id uuid, p_user_ids uuid[], p_confirm_delete boolean DEFAULT false)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
    v_group_id uuid;
    v_creator_id uuid;
    v_owner_id uuid;
    v_round_type text;
BEGIN

    -- 1. Check round and lock
    SELECT r.group_id, r.created_by, g.owner_id, r.round_type
    INTO v_group_id, v_creator_id, v_owner_id, v_round_type
    FROM public.golf_rounds r
    JOIN public.golf_groups g ON g.id = r.group_id
    WHERE r.id = p_round_id
    FOR UPDATE OF r;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Round not found';
    END IF;

    -- 2. Check permission
    IF auth.uid() IS NULL OR NOT (
        auth.uid() IS NOT DISTINCT FROM v_owner_id
        OR auth.uid() IS NOT DISTINCT FROM v_creator_id
    ) THEN
        RAISE EXCEPTION 'Permission denied';
    END IF;

    -- 3. Group round only
    IF v_round_type IS DISTINCT FROM 'group' THEN
        RAISE EXCEPTION 'Only group rounds are supported';
    END IF;

    -- 4. Minimum 1 player
    IF COALESCE(cardinality(p_user_ids), 0) = 0 THEN
        RAISE EXCEPTION 'At least one player is required';
    END IF;

    -- 5. Validate group members
    IF EXISTS (
        SELECT 1
        FROM unnest(p_user_ids) AS u(user_id)
        WHERE NOT EXISTS (
            SELECT 1
            FROM public.golf_group_members gm
            WHERE gm.group_id = v_group_id
              AND gm.user_id = u.user_id
        )
    ) THEN
        RAISE EXCEPTION 'Invalid group member';
    END IF;

    -- 6. Lock existing players
    PERFORM 1
    FROM public.golf_round_players
    WHERE round_id = p_round_id
    FOR UPDATE;

    -- 7. Check confirmation before removing players
    IF EXISTS (
        SELECT 1
        FROM public.golf_round_players p
        WHERE p.round_id = p_round_id
          AND (
              p.user_id IS NULL
              OR NOT (p.user_id = ANY(p_user_ids))
          )
    ) AND p_confirm_delete IS DISTINCT FROM true THEN
        RAISE EXCEPTION 'DELETE_CONFIRMATION_REQUIRED';
    END IF;

    -- 8. Add selected players
    INSERT INTO public.golf_round_players (
        round_id,
        user_id,
        member_name
    )
    SELECT
        p_round_id,
        gm.user_id,
        coalesce(public.golfgag_shared_name(p.nickname,p.first_name),'ไม่ระบุชื่อ')
    FROM public.golf_group_members gm
    left join public.profiles p on p.id=gm.user_id
    WHERE gm.group_id = v_group_id
      AND gm.user_id = ANY(p_user_ids)
    ON CONFLICT (round_id, user_id) DO NOTHING;

    -- 9. Remove unselected players
    DELETE FROM public.golf_round_players
    WHERE round_id = p_round_id
      AND (
          user_id IS NULL
          OR NOT (user_id = ANY(p_user_ids))
      );

END;
$function$;

-- set_golf_group_member_info: safe snapshot for future entries only.
CREATE OR REPLACE FUNCTION public.set_golf_group_member_info()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
    SELECT
        p.member_id,
        coalesce(public.golfgag_shared_name(p.nickname,p.first_name),'สมาชิกก๊วน'),
        g.group_name,
        g.group_no
    INTO
        NEW.member_id,
        NEW.member_name,
        NEW.group_name,
        NEW.group_no
    FROM public.profiles AS p
    CROSS JOIN public.golf_groups AS g
    WHERE p.id = NEW.user_id
      AND g.id = NEW.group_id;

    IF NEW.member_id IS NULL
       OR NEW.member_name IS NULL
       OR NEW.group_name IS NULL
       OR NEW.group_no IS NULL THEN
        RAISE EXCEPTION 'ไม่พบข้อมูลสมาชิกหรือกลุ่ม';
    END IF;

    RETURN NEW;
END;
$function$;
