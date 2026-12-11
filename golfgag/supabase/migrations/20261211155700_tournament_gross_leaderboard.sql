-- A private results toggle; no change to scorecards or existing public tournament visibility.
alter table golfgag_tournament_internal.stroke_rounds
  add column results_published_at timestamptz;

create function golfgag_tournament_internal.get_golf_tournament_gross_leaderboard(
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
begin
  if v_user is null or coalesce(auth.jwt()->>'is_anonymous','false')='true' then return null; end if;
  select * into v_event from public.golf_tournaments where id=p_tournament_id and status in ('in_progress','completed');
  if not found then return null; end if;
  select * into v_round from golfgag_tournament_internal.stroke_rounds where tournament_id=p_tournament_id;
  if not found then return null; end if;
  v_owner := v_event.created_by = v_user;
  v_holes := cardinality(v_round.pars);

  if not v_owner then
    if v_event.status <> 'completed' or v_round.closed_at is null or v_round.results_published_at is null then return null; end if;
    if not exists (select 1 from golfgag_tournament_internal.stroke_cards
      where tournament_id=p_tournament_id and user_id=v_user) then return null; end if;
  end if;

  return (
    with totals as (
      select c.user_id, coalesce(nullif(btrim(p.nickname),''),'ผู้เล่น Golfgag') as nickname,
        (select count(*)::integer from unnest(c.strokes) x(n) where x.n is not null) as holes_played,
        (select coalesce(sum(x.n),0)::integer from unnest(c.strokes) x(n)) as gross
      from golfgag_tournament_internal.stroke_cards c
      left join public.profiles p on p.id=c.user_id
      where c.tournament_id=p_tournament_id
    ), ranked as (
      select user_id,rank() over (order by gross) as place from totals where holes_played=v_holes
    ), page as (
      select t.user_id,t.nickname,t.holes_played,r.place,
        case when r.place is not null then t.gross else null end as gross
      from totals t left join ranked r using (user_id)
      where v_owner or r.place is not null
      order by r.place nulls last,t.holes_played desc,t.nickname,t.user_id
      offset greatest(coalesce(p_offset,0),0) limit 25
    )
    select jsonb_build_object(
      'published', v_round.results_published_at is not null,
      'final', v_round.closed_at is not null and v_event.status='completed',
      'can_publish', coalesce(v_owner and v_round.closed_at is not null and v_event.status='completed'
        and exists (select 1 from ranked),false),
      'holes',v_holes,
      'total_par',(select sum(x.n) from unnest(v_round.pars) x(n)),
      'total_players',(select count(*) from totals),
      'complete_players',(select count(*) from ranked),
      'row_count',case when v_owner then (select count(*) from totals) else (select count(*) from ranked) end,
      'rows',coalesce((select jsonb_agg(jsonb_build_object(
        'place',p.place,'gross',p.gross,'nickname',p.nickname,'holes_played',p.holes_played,'is_me',p.user_id=v_user
      ) order by p.place nulls last,p.holes_played desc,p.nickname,p.user_id) from page p),'[]'::jsonb)
    )
  );
end;
$$;

create function golfgag_tournament_internal.set_golf_tournament_gross_results_publication(
  p_tournament_id uuid,p_publish boolean
)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_event public.golf_tournaments%rowtype;
  v_round golfgag_tournament_internal.stroke_rounds%rowtype;
begin
  if v_user is null or coalesce(auth.jwt()->>'is_anonymous','false')='true' then
    raise exception 'NOT_AUTHORIZED' using errcode='42501';
  end if;
  if p_publish is null then raise exception 'INVALID_PUBLICATION'; end if;
  select * into v_event from public.golf_tournaments where id=p_tournament_id and created_by=v_user for update;
  if not found then raise exception 'NOT_AUTHORIZED' using errcode='42501'; end if;
  select * into v_round from golfgag_tournament_internal.stroke_rounds where tournament_id=p_tournament_id;
  if not found then raise exception 'RESULTS_NOT_READY'; end if;
  if p_publish then
    if v_event.status is distinct from 'completed' or v_round.closed_at is null
      or not exists (select 1 from golfgag_tournament_internal.stroke_cards
        where tournament_id=p_tournament_id and cardinality(strokes)=cardinality(v_round.pars)
          and array_position(strokes,null) is null) then
      raise exception 'RESULTS_NOT_READY';
    end if;
    update golfgag_tournament_internal.stroke_rounds
    set results_published_at=pg_catalog.clock_timestamp()
    where tournament_id=p_tournament_id and results_published_at is null;
  else
    update golfgag_tournament_internal.stroke_rounds
    set results_published_at=null where tournament_id=p_tournament_id and results_published_at is not null;
  end if;
  return golfgag_tournament_internal.get_golf_tournament_gross_leaderboard(p_tournament_id,0);
end;
$$;

create function public.get_golf_tournament_gross_leaderboard(p_tournament_id uuid,p_offset integer default 0)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select golfgag_tournament_internal.get_golf_tournament_gross_leaderboard(p_tournament_id,p_offset);
$$;
revoke all on function golfgag_tournament_internal.get_golf_tournament_gross_leaderboard(uuid,integer) from public, anon, authenticated;
revoke all on function public.get_golf_tournament_gross_leaderboard(uuid,integer) from public, anon, authenticated;
grant execute on function golfgag_tournament_internal.get_golf_tournament_gross_leaderboard(uuid,integer) to authenticated;
grant execute on function public.get_golf_tournament_gross_leaderboard(uuid,integer) to authenticated;

create function public.set_golf_tournament_gross_results_publication(p_tournament_id uuid,p_publish boolean)
returns jsonb language sql security invoker set search_path = '' as $$
  select golfgag_tournament_internal.set_golf_tournament_gross_results_publication(p_tournament_id,p_publish);
$$;
revoke all on function golfgag_tournament_internal.set_golf_tournament_gross_results_publication(uuid,boolean) from public, anon, authenticated;
revoke all on function public.set_golf_tournament_gross_results_publication(uuid,boolean) from public, anon, authenticated;
grant execute on function golfgag_tournament_internal.set_golf_tournament_gross_results_publication(uuid,boolean) to authenticated;
grant execute on function public.set_golf_tournament_gross_results_publication(uuid,boolean) to authenticated;
