-- Experience is a read-only aggregate of uniquely completed personal scorecards.
-- Never expose private scorecards or their par/score breakdowns to other members.
create schema if not exists golfgag_exp_internal;
revoke all on schema golfgag_exp_internal from public, anon, authenticated;
grant usage on schema golfgag_exp_internal to authenticated;

create function golfgag_exp_internal.hole_exp_units(p_strokes integer, p_par integer)
returns integer language sql immutable security invoker set search_path = '' as $$
  select case
    when p_strokes is null or p_strokes <= 0 then 0
    when p_strokes = 1 then 100
    when p_par is null or p_par not between 3 and 6 then 0
    when p_strokes - p_par <= -3 then 50
    when p_strokes - p_par = -2 then 6
    when p_strokes - p_par = -1 then 4
    when p_strokes - p_par = 0 then 2
    when p_strokes - p_par = 1 then 1
    when p_strokes - p_par = 2 then 0
    else -2 end;
$$;
revoke all on function golfgag_exp_internal.hole_exp_units(integer,integer) from public, anon, authenticated;

create function golfgag_exp_internal.get_experience(p_group_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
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
        coalesce(nullif(btrim(m.member_name),''),'สมาชิกก๊วน') as player_name
      from public.golf_group_members m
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
$$;
revoke all on function golfgag_exp_internal.get_experience(uuid) from public, anon, authenticated;
grant execute on function golfgag_exp_internal.get_experience(uuid) to authenticated;

create function public.get_golf_experience(p_group_id uuid default null)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select golfgag_exp_internal.get_experience(p_group_id);
$$;
revoke all on function public.get_golf_experience(uuid) from public, anon, authenticated;
grant execute on function public.get_golf_experience(uuid) to authenticated;
