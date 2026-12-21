-- Add completed scorecard averages per course, keeping the existing dashboard RPC and date scope.
create or replace function public.get_my_golf_statistics_dashboard(p_start date default null, p_end date default null)
returns jsonb
language sql stable security invoker set search_path = ''
as $$
with actor as (select auth.uid() as uid),
group_rounds as (
  select r.id, r.play_date, r.created_at, r.hole_count,
    coalesce(nullif(trim(c.course_name), ''), nullif(trim(split_part(r.course_name, ' - ', 1)), ''), 'ไม่ระบุสนาม') as course,
    rp.id as player_id,
    coalesce(r.closed_hole_pars, layout.pars) as pars
  from actor a
  join public.golf_round_players rp on rp.user_id = a.uid
  join public.golf_rounds r on r.id = rp.round_id
  left join public.golf_courses c on c.id = r.golf_course_id
  left join lateral (
    select array_agg(l.hole_pars[h.n] order by rl.play_order, h.n) as pars
    from public.golf_round_layouts rl
    join public.golf_course_layouts l on l.id = rl.golf_course_layout_id
    cross join lateral generate_series(1, l.hole_count) h(n)
    where rl.round_id = r.id and r.closed_hole_pars is null
  ) layout on true
),
casual_rounds as (
  select r.id, r.play_date, r.created_at, r.hole_count,
    coalesce(nullif(trim(c.course_name), ''), nullif(trim(split_part(r.course_name, ' - ', 1)), ''), 'ไม่ระบุสนาม') as course,
    rp.id as player_id, r.hole_pars
  from actor a
  join public.casual_rounds r on r.user_id = a.uid
  join lateral (
    select p.id from public.casual_round_players p where p.round_id = r.id and p.is_me is true
    order by p.sort_order, p.id limit 1
  ) rp on true
  left join lateral (
    select match.course_name from public.golf_courses match
    where lower(r.course_name) = lower(match.course_name)
       or starts_with(lower(r.course_name), lower(match.course_name) || ' - ')
    order by char_length(match.course_name) desc, match.id limit 1
  ) c on true
),
hole_scores as (
  select 'group'::text as source, r.id, r.play_date, r.created_at, r.hole_count, r.course,
    s.hole_number, s.strokes, r.pars[s.hole_number] as par
  from group_rounds r
  join public.golf_round_scores s on s.round_id = r.id and s.player_id = r.player_id
  where s.hole_number between 1 and r.hole_count and s.strokes > 0
  union all
  select 'casual', r.id, r.play_date, r.created_at, r.hole_count, r.course,
    s.hole_number, s.strokes,
    case when r.hole_pars ->> (s.hole_number - 1) in ('3','4','5','6')
      then (r.hole_pars ->> (s.hole_number - 1))::integer end
  from casual_rounds r
  join public.casual_round_scores s on s.round_id = r.id and s.player_id = r.player_id
  where s.hole_number between 1 and r.hole_count and s.strokes > 0
),
cards as (
  select source, id, play_date, created_at, hole_count, course, count(*) as holes_played,
    count(distinct hole_number) as distinct_holes, sum(strokes) as gross,
    sum(strokes - coalesce(par, 4))::numeric * greatest(18, count(*)) / count(*) as handicap_diff
  from hole_scores
  group by source, id, play_date, created_at, hole_count, course
),
filtered as (
  select * from cards where (p_start is null or play_date >= p_start) and (p_end is null or play_date < p_end)
),
complete as (
  select * from filtered where holes_played = hole_count and distinct_holes = hole_count
),
course_counts as (
  select min(course) as name, count(*) as rounds,
    count(*) filter (where hole_count = 9 and holes_played = 9 and distinct_holes = 9) as count_9,
    count(*) filter (where hole_count = 18 and holes_played = 18 and distinct_holes = 18) as count_18,
    round(avg(gross) filter (where hole_count = 9 and holes_played = 9 and distinct_holes = 9), 1) as average_9,
    round(avg(gross) filter (where hole_count = 18 and holes_played = 18 and distinct_holes = 18), 1) as average_18
  from filtered group by lower(course)
),
categories as (
  select case
    when s.strokes = 1 then 'hole_in_one'
    when s.par is null or s.par not between 3 and 6 then 'unclassified'
    when s.strokes - s.par <= -4 then 'condor'
    when s.strokes - s.par = -3 then 'albatross'
    when s.strokes - s.par = -2 then 'eagle'
    when s.strokes - s.par = -1 then 'birdie'
    when s.strokes - s.par = 0 then 'par'
    when s.strokes - s.par = 1 then 'bogey'
    when s.strokes - s.par = 2 then 'double_bogey'
    else 'blowup'
  end as kind
  from hole_scores s
  where (p_start is null or s.play_date >= p_start) and (p_end is null or s.play_date < p_end)
),
category_counts as (select kind, count(*) as n from categories group by kind),
hcp_count as (select count(*) as n from cards),
hcp as (
  -- Same app estimate as the profile, across all dates. Not an official Handicap Index.
  select floor(avg(t.handicap_diff) * 10 + 0.5) / 10 as value
  from (
    select handicap_diff from cards order by handicap_diff limit
      (select case when n >= 20 then 8 when n >= 19 then 7 when n >= 17 then 6
       when n >= 15 then 5 when n >= 12 then 4 when n >= 9 then 3 when n >= 6 then 2 else 1 end from hcp_count)
  ) t
),
score_summaries as (
  select sizes.n,
    jsonb_build_object(
      'count', (select count(*) from complete where hole_count = sizes.n),
      'average', (select round(avg(gross), 1) from complete where hole_count = sizes.n),
      'best', (select jsonb_build_object('score', gross, 'date', play_date, 'course', course)
        from complete where hole_count = sizes.n order by gross, play_date desc, created_at desc, source, id limit 1),
      'worst', (select jsonb_build_object('score', gross, 'date', play_date, 'course', course)
        from complete where hole_count = sizes.n order by gross desc, play_date desc, created_at desc, source, id limit 1),
      'recent', (select coalesce(jsonb_agg(jsonb_build_object('score', t.gross, 'date', t.play_date, 'course', t.course)
        order by t.play_date, t.created_at, t.source, t.id), '[]'::jsonb)
        from (select * from complete where hole_count = sizes.n
          order by play_date desc, created_at desc, source desc, id desc limit 10) t)
    ) as data from (values (9),(18)) sizes(n)
)
select jsonb_build_object(
  'total_rounds', (select count(*) from filtered),
  'complete_rounds', (select count(*) from complete),
  'handicap', coalesce((select value from hcp), (select p.handicap_index from public.profiles p join actor a on p.id = a.uid)),
  'first_date', (select min(play_date) from cards),
  'last_date', (select max(play_date) from cards),
  'holes', (select count(*) from categories),
  'categories', (select coalesce(jsonb_object_agg(kind,n), '{}'::jsonb) from category_counts),
  'courses', (select coalesce(jsonb_agg(jsonb_build_object('name',name,'rounds',rounds,'count_9',count_9,'count_18',count_18,
    'average_9',average_9,'average_18',average_18) order by rounds desc, name), '[]'::jsonb) from course_counts),
  'scores', (select jsonb_object_agg(n,data) from score_summaries)
)
$$;

revoke all on function public.get_my_golf_statistics_dashboard(date,date) from public, anon, authenticated;
grant execute on function public.get_my_golf_statistics_dashboard(date,date) to authenticated;
