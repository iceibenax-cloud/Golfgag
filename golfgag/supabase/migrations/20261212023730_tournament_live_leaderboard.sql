-- Live sharing starts disabled. Final result publication remains separate.
alter table golfgag_tournament_internal.stroke_rounds
  add column live_leaderboard_enabled boolean not null default false;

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
begin
  if v_user is null or coalesce(auth.jwt()->>'is_anonymous','false')='true' then return null; end if;
  select * into v_event from public.golf_tournaments where id=p_tournament_id and status in ('in_progress','completed');
  if not found then return null; end if;
  select * into v_round from golfgag_tournament_internal.stroke_rounds where tournament_id=p_tournament_id;
  if not found then return null; end if;
  v_owner := v_event.created_by = v_user;
  v_holes := cardinality(v_round.pars);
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
        score.holes_played,score.gross,score.to_par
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
      select user_id,rank() over (order by case when v_live then to_par else gross end) as place
      from totals where case when v_live then holes_played>0 else holes_played=v_holes end
    ), page as (
      select t.user_id,t.nickname,t.holes_played,r.place,
        case when r.place is not null then t.gross end as gross,
        case when r.place is not null then t.to_par end as to_par
      from totals t left join ranked r using (user_id)
      where v_owner or r.place is not null
      order by r.place nulls last,t.holes_played desc,t.nickname,t.user_id
      offset greatest(coalesce(p_offset,0),0) limit 25
    )
    select jsonb_build_object(
      'live', v_live,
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
        'place',p.place,'gross',p.gross,'to_par',p.to_par,'nickname',p.nickname,'holes_played',p.holes_played,'is_me',p.user_id=v_user
      ) order by p.place nulls last,p.holes_played desc,p.nickname,p.user_id) from page p),'[]'::jsonb)
    )
  );
end;
$$;

create function golfgag_tournament_internal.set_golf_tournament_live_leaderboard(p_tournament_id uuid,p_enabled boolean)
returns boolean
language plpgsql security definer set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_status text;
begin
  if v_user is null or coalesce(auth.jwt()->>'is_anonymous','false')='true' then
    raise exception 'NOT_AUTHORIZED' using errcode='42501';
  end if;
  if p_enabled is null then raise exception 'INVALID_PUBLICATION'; end if;
  select status into v_status from public.golf_tournaments
    where id=p_tournament_id and created_by=v_user for update;
  if not found then raise exception 'NOT_AUTHORIZED' using errcode='42501'; end if;
  if v_status <> 'in_progress' then raise exception 'ROUND_NOT_LIVE'; end if;
  update golfgag_tournament_internal.stroke_rounds
    set live_leaderboard_enabled=p_enabled where tournament_id=p_tournament_id and closed_at is null;
  if not found then raise exception 'ROUND_NOT_LIVE'; end if;
  return p_enabled;
end;
$$;

create function public.set_golf_tournament_live_leaderboard(p_tournament_id uuid,p_enabled boolean)
returns boolean language sql security invoker set search_path = '' as $$
  select golfgag_tournament_internal.set_golf_tournament_live_leaderboard(p_tournament_id,p_enabled);
$$;

revoke all on function golfgag_tournament_internal.set_golf_tournament_live_leaderboard(uuid,boolean) from public, anon, authenticated;
revoke all on function public.set_golf_tournament_live_leaderboard(uuid,boolean) from public, anon, authenticated;
grant execute on function golfgag_tournament_internal.set_golf_tournament_live_leaderboard(uuid,boolean) to authenticated;
grant execute on function public.set_golf_tournament_live_leaderboard(uuid,boolean) to authenticated;
