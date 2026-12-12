create or replace function public.get_golf_group_ranking(p_group_id uuid, p_holes integer, p_period text)
returns table (
  "position" bigint,
  player_name text,
  rounds_played bigint,
  average_gross numeric,
  best_gross bigint,
  is_me boolean
)
language plpgsql
stable
security invoker
set search_path = ''
as $$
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
    select rank() over (order by a.avg_gross), coalesce(nullif(btrim(g.member_name), ''), 'สมาชิกก๊วน'),
           a.played, a.avg_gross, a.low_gross, a.user_id = v_user
    from aggregates a
    join public.golf_group_members g on g.group_id = p_group_id and g.user_id = a.user_id
    order by a.avg_gross, a.played desc, g.member_name, a.user_id;
end;
$$;

revoke all on function public.get_golf_group_ranking(uuid, integer, text) from public, anon, authenticated;
grant execute on function public.get_golf_group_ranking(uuid, integer, text) to authenticated;

-- Keep the existing two-parameter request working during preview/production rollout.
create or replace function public.get_golf_group_ranking(p_group_id uuid, p_holes integer)
returns table (
  "position" bigint,
  player_name text,
  rounds_played bigint,
  average_gross numeric,
  best_gross bigint,
  is_me boolean
)
language sql
stable
security invoker
set search_path = ''
as $$
  select * from public.get_golf_group_ranking(p_group_id, p_holes, 'all'::text);
$$;

revoke all on function public.get_golf_group_ranking(uuid, integer) from public, anon, authenticated;
grant execute on function public.get_golf_group_ranking(uuid, integer) to authenticated;

-- Remove the broad read grant; keep the existing members-only SELECT policy.
drop policy if exists allow_read_all_scores on public.golf_round_scores;
