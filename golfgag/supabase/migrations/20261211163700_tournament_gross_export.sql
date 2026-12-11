-- Organizer export is a consistent snapshot of the entire completed round.
create function golfgag_tournament_internal.export_golf_tournament_gross_results(p_tournament_id uuid)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_event public.golf_tournaments%rowtype;
  v_round golfgag_tournament_internal.stroke_rounds%rowtype;
  v_holes integer;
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

  return (
    with totals as (
      select c.user_id,coalesce(nullif(btrim(p.nickname),''),'ผู้เล่น Golfgag') as nickname,
        (select count(*)::integer from unnest(c.strokes) x(n) where x.n is not null) as holes_played,
        (select coalesce(sum(x.n),0)::integer from unnest(c.strokes) x(n)) as gross
      from golfgag_tournament_internal.stroke_cards c left join public.profiles p on p.id=c.user_id
      where c.tournament_id=p_tournament_id
    ), ranks as (
      select user_id,rank() over (order by gross) as place from totals where holes_played=v_holes
    ), event_par as (
      select sum(x.n) as par from unnest(v_round.pars) x(n)
    )
    select jsonb_build_object(
      'name',v_event.tournament_name,'tournament_date',v_event.tournament_date,'holes',v_holes,
      'published',v_round.results_published_at is not null,
      'rows',coalesce((select jsonb_agg(jsonb_build_object(
        'place',r.place,'nickname',t.nickname,'holes_played',t.holes_played,
        'gross',case when r.place is not null then t.gross end,
        'to_par',case when r.place is not null then t.gross-(select par from event_par) end
      ) order by r.place nulls last,t.holes_played desc,t.nickname,t.user_id)
      from totals t left join ranks r using(user_id)),'[]'::jsonb)
    )
  );
end;
$$;

create function public.export_golf_tournament_gross_results(p_tournament_id uuid)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select golfgag_tournament_internal.export_golf_tournament_gross_results(p_tournament_id);
$$;
revoke all on function golfgag_tournament_internal.export_golf_tournament_gross_results(uuid) from public, anon, authenticated;
revoke all on function public.export_golf_tournament_gross_results(uuid) from public, anon, authenticated;
grant execute on function golfgag_tournament_internal.export_golf_tournament_gross_results(uuid) to authenticated;
grant execute on function public.export_golf_tournament_gross_results(uuid) to authenticated;
