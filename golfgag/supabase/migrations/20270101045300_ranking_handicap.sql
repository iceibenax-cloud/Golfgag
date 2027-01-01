-- Share only the current estimated Handicap of members of the selected group.
-- Match Golf Statistics' existing lifetime calculation, including partial cards,
-- while keeping individual private cards and nonmembers out of the response.
create function golfgag_exp_internal.get_group_handicaps(p_group_id uuid)
returns table (user_id uuid, handicap numeric)
language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null or coalesce(auth.jwt()->>'is_anonymous','false')='true' then
    raise exception 'GROUP_HANDICAP_FORBIDDEN' using errcode='42501';
  end if;
  if p_group_id is null then return; end if;
  if not exists(select 1 from public.golf_group_members m
      where m.group_id=p_group_id and m.user_id=auth.uid()) then
    raise exception 'GROUP_HANDICAP_FORBIDDEN' using errcode='42501';
  end if;
  return query
  with members as materialized (
    select distinct m.user_id from public.golf_group_members m
    where m.group_id=p_group_id and m.user_id is not null
  ), group_rounds as materialized (
    select p.user_id,r.id,p.id as player_id,r.hole_count,
      coalesce(r.closed_hole_pars,layout.pars) as pars
    from members m join public.golf_round_players p on p.user_id=m.user_id
    join public.golf_rounds r on r.id=p.round_id
    left join lateral (
      select array_agg(l.hole_pars[h.n] order by rl.play_order,h.n) as pars
      from public.golf_round_layouts rl join public.golf_course_layouts l on l.id=rl.golf_course_layout_id
      cross join lateral generate_series(1,l.hole_count) h(n)
      where rl.round_id=r.id and r.closed_hole_pars is null
    ) layout on true
  ), casual_rounds as materialized (
    select r.user_id,r.id,r.hole_count,r.hole_pars,p.id as player_id
    from members m join public.casual_rounds r on r.user_id=m.user_id
    join lateral (
      select cp.id from public.casual_round_players cp where cp.round_id=r.id and cp.is_me is true
      order by cp.sort_order,cp.id limit 1
    ) p on true
  ), cards as (
    select r.user_id,r.id,sum(s.strokes-coalesce(r.pars[s.hole_number],4))::numeric * greatest(18,count(*))/count(*) as diff
    from group_rounds r join public.golf_round_scores s on s.round_id=r.id and s.player_id=r.player_id
    where s.hole_number between 1 and r.hole_count and s.strokes>0
    group by r.user_id,r.id
    union all
    select r.user_id,r.id,sum(s.strokes-coalesce(case when r.hole_pars->>(s.hole_number-1) in ('3','4','5','6')
      then (r.hole_pars->>(s.hole_number-1))::integer end,4))::numeric * greatest(18,count(*))/count(*) as diff
    from casual_rounds r join public.casual_round_scores s on s.round_id=r.id and s.player_id=r.player_id
    where s.hole_number between 1 and r.hole_count and s.strokes>0
    group by r.user_id,r.id
  ), ordered as (
    select c.user_id,c.diff,row_number() over(partition by c.user_id order by c.diff) as pos,
      count(*) over(partition by c.user_id) as n from cards c
  ), hcp as (
    select o.user_id, floor(avg(o.diff)*10+0.5)/10 as value
    from ordered o where o.pos <= case when o.n>=20 then 8 when o.n>=19 then 7 when o.n>=17 then 6
      when o.n>=15 then 5 when o.n>=12 then 4 when o.n>=9 then 3 when o.n>=6 then 2 else 1 end
    group by o.user_id
  )
  select m.user_id,coalesce(h.value,p.handicap_index) from members m
  left join hcp h on h.user_id=m.user_id
  left join public.profiles p on p.id=m.user_id;
end;
$$;
revoke all on function golfgag_exp_internal.get_group_handicaps(uuid) from public,anon,authenticated;
grant execute on function golfgag_exp_internal.get_group_handicaps(uuid) to authenticated;

-- Preserve the legacy result shape for older clients. The new read path
-- joins by user ID, not display name (names may coincide).
CREATE OR REPLACE FUNCTION public.get_golf_group_ranking_with_handicap(p_group_id uuid, p_holes integer, p_period text)
 RETURNS TABLE("position" bigint, player_name text, rounds_played bigint, average_gross numeric, best_gross bigint, is_me boolean, handicap numeric)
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
           a.played, a.avg_gross, a.low_gross, a.user_id = v_user, h.handicap
    from aggregates a
    join public.golf_group_members g on g.group_id = p_group_id and g.user_id = a.user_id
    left join public.get_group_player_names(p_group_id) names on names.user_id=a.user_id
    left join golfgag_exp_internal.get_group_handicaps(p_group_id) h on h.user_id=a.user_id
    order by a.avg_gross, a.played desc, names.nickname, names.full_name, a.user_id;
end;
$function$;

revoke all on function public.get_golf_group_ranking_with_handicap(uuid,integer,text) from public,anon,authenticated;
grant execute on function public.get_golf_group_ranking_with_handicap(uuid,integer,text) to authenticated;

-- Add an optional aggregate field to the existing EXP response.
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
    ), handicaps as materialized (
      select h.* from (select p_group_id as gid where p_group_id is not null) g
      cross join lateral golfgag_exp_internal.get_group_handicaps(g.gid) h
    ), ranked as (
      select rank() over (order by t.exp desc) as position,m.player_name,t.exp,m.user_id=v_user as is_me,h.handicap
      from members m join totals t on t.user_id=m.user_id
      left join handicaps h on h.user_id=m.user_id
    )
    select jsonb_build_object(
      'me',(select jsonb_build_object('exp',exp,'completed_rounds',completed_rounds) from totals where user_id=v_user),
      'members',coalesce((select jsonb_agg(to_jsonb(r) order by r.position,r.player_name,r.is_me desc) from ranked r),'[]'::jsonb)
    )
  );
end;
$function$;

