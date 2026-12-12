-- Private, read-only progress for the organizer. No stroke values or user IDs
-- are returned, and the existing submission and visibility rules are unchanged.
create function golfgag_tournament_internal.get_golf_tournament_scorecard_progress(
  p_tournament_id uuid,p_offset integer default 0
)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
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
      select c.user_id, coalesce(nullif(btrim(p.nickname),''),'ผู้เล่น Golfgag') as nickname,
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
$$;

create function public.get_golf_tournament_scorecard_progress(p_tournament_id uuid,p_offset integer default 0)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select golfgag_tournament_internal.get_golf_tournament_scorecard_progress(p_tournament_id,p_offset);
$$;
revoke all on function golfgag_tournament_internal.get_golf_tournament_scorecard_progress(uuid,integer) from public, anon, authenticated;
revoke all on function public.get_golf_tournament_scorecard_progress(uuid,integer) from public, anon, authenticated;
grant execute on function golfgag_tournament_internal.get_golf_tournament_scorecard_progress(uuid,integer) to authenticated;
grant execute on function public.get_golf_tournament_scorecard_progress(uuid,integer) to authenticated;
