-- Submission confirms a complete private card. It does not publish results or change Gross ranking.
alter table golfgag_tournament_internal.stroke_cards
  add column submitted_at timestamptz;

create or replace function golfgag_tournament_internal.get_golf_tournament_stroke_round(p_tournament_id uuid)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_event public.golf_tournaments%rowtype;
  v_round golfgag_tournament_internal.stroke_rounds%rowtype;
  v_card integer[];
  v_submitted timestamptz;
  v_owner boolean;
  v_published boolean;
begin
  if v_user is null or coalesce(auth.jwt()->>'is_anonymous','false')='true' then return null; end if;
  select * into v_event from public.golf_tournaments where id = p_tournament_id;
  if not found then return null; end if;
  v_owner := v_event.created_by = v_user;
  select * into v_round from golfgag_tournament_internal.stroke_rounds where tournament_id = p_tournament_id;
  select strokes,submitted_at into v_card,v_submitted from golfgag_tournament_internal.stroke_cards
  where tournament_id = p_tournament_id and user_id = v_user;
  if v_event.status in ('draft','cancelled') or (not v_owner and v_card is null) then return null; end if;
  v_published := exists (
    select 1 from golfgag_tournament_internal.pairings_publications
    where tournament_id = p_tournament_id
      and pairings_version = golfgag_tournament_internal.pairings_version(p_tournament_id)
  );
  return jsonb_build_object(
    'started', v_round.started_at is not null,
    'closed', v_round.closed_at is not null or v_event.status = 'completed',
    'can_start', coalesce(v_owner and v_round.started_at is null
      and v_event.status in ('registration_open','registration_closed') and v_published
      and v_event.tournament_date = (now() at time zone 'Asia/Bangkok')::date,false),
    'can_close', coalesce(v_owner and v_round.started_at is not null and v_round.closed_at is null and v_event.status = 'in_progress',false),
    'can_score', coalesce(v_card is not null and v_submitted is null and v_round.closed_at is null and v_event.status = 'in_progress',false),
    'submitted_at',v_submitted,
    'can_manage_submission',coalesce(v_card is not null and v_round.closed_at is null and v_event.status='in_progress',false),
    'cards_submitted',case when v_owner and v_round.started_at is not null then (
      select count(*) from golfgag_tournament_internal.stroke_cards where tournament_id=p_tournament_id and submitted_at is not null) end,
    'cards_waiting_submission',case when v_owner and v_round.started_at is not null then (
      select count(*) from golfgag_tournament_internal.stroke_cards where tournament_id=p_tournament_id
        and submitted_at is null and array_position(strokes,null) is null) end,
    'pars', v_round.pars, 'strokes', v_card,
    'cards_total', case when v_owner and v_round.started_at is not null then (
      select count(*) from golfgag_tournament_internal.stroke_cards where tournament_id = p_tournament_id) end,
    'cards_complete', case when v_owner and v_round.started_at is not null then (
      select count(*) from golfgag_tournament_internal.stroke_cards
      where tournament_id = p_tournament_id and array_position(strokes,null) is null) end
  );
end;
$$;

create or replace function golfgag_tournament_internal.save_golf_tournament_stroke(
  p_tournament_id uuid,p_hole integer,p_expected integer,p_strokes integer
)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_status text;
  v_card integer[];
  v_submitted timestamptz;
begin
  if v_user is null or coalesce(auth.jwt()->>'is_anonymous','false')='true' then
    raise exception 'NOT_AUTHORIZED' using errcode='42501';
  end if;
  if p_hole is null or (p_strokes is not null and p_strokes not between 1 and 30) then
    raise exception 'INVALID_STROKES';
  end if;
  -- Scorecards may write concurrently; start and close take an exclusive event lock.
  select status into v_status from public.golf_tournaments where id=p_tournament_id for key share;
  select strokes,submitted_at into v_card,v_submitted from golfgag_tournament_internal.stroke_cards
  where tournament_id=p_tournament_id and user_id=v_user for update;
  if not found then raise exception 'NOT_AUTHORIZED' using errcode='42501'; end if;
  if v_status is distinct from 'in_progress' or not exists (
    select 1 from golfgag_tournament_internal.stroke_rounds where tournament_id=p_tournament_id and closed_at is null) then
    raise exception 'ROUND_CLOSED';
  end if;
  if v_submitted is not null then raise exception 'CARD_SUBMITTED'; end if;
  if p_hole<1 or p_hole>cardinality(v_card) then raise exception 'INVALID_STROKES'; end if;
  if v_card[p_hole] is distinct from p_expected and v_card[p_hole] is distinct from p_strokes then
    raise exception 'SCORE_CHANGED';
  end if;
  if v_card[p_hole] is distinct from p_strokes then
    update golfgag_tournament_internal.stroke_cards set strokes[p_hole]=p_strokes
    where tournament_id=p_tournament_id and user_id=v_user;
  end if;
  return golfgag_tournament_internal.get_golf_tournament_stroke_round(p_tournament_id);
end;
$$;

create function golfgag_tournament_internal.set_golf_tournament_stroke_submission(
  p_tournament_id uuid,p_submit boolean,p_expected integer[]
)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_status text;
  v_card golfgag_tournament_internal.stroke_cards%rowtype;
begin
  if v_user is null or coalesce(auth.jwt()->>'is_anonymous','false')='true' then
    raise exception 'NOT_AUTHORIZED' using errcode='42501';
  end if;
  if p_submit is null then raise exception 'INVALID_SUBMISSION'; end if;
  select status into v_status from public.golf_tournaments where id=p_tournament_id for key share;
  select * into v_card from golfgag_tournament_internal.stroke_cards
    where tournament_id=p_tournament_id and user_id=v_user for update;
  if not found then raise exception 'NOT_AUTHORIZED' using errcode='42501'; end if;
  if v_status is distinct from 'in_progress' or not exists (
    select 1 from golfgag_tournament_internal.stroke_rounds where tournament_id=p_tournament_id and closed_at is null) then
    raise exception 'ROUND_CLOSED';
  end if;
  if p_submit then
    if v_card.strokes is distinct from p_expected then raise exception 'SCORE_CHANGED'; end if;
    if array_position(v_card.strokes,null) is not null then raise exception 'CARD_INCOMPLETE'; end if;
    update golfgag_tournament_internal.stroke_cards set submitted_at=pg_catalog.clock_timestamp()
    where tournament_id=p_tournament_id and user_id=v_user and submitted_at is null;
  else
    update golfgag_tournament_internal.stroke_cards set submitted_at=null
    where tournament_id=p_tournament_id and user_id=v_user and submitted_at is not null;
  end if;
  return golfgag_tournament_internal.get_golf_tournament_stroke_round(p_tournament_id);
end;
$$;

create function golfgag_tournament_internal.get_golf_tournament_stroke_pending_cards(
  p_tournament_id uuid,p_offset integer default 0
)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
begin
  if v_user is null or coalesce(auth.jwt()->>'is_anonymous','false')='true' or not exists (
    select 1 from public.golf_tournaments where id=p_tournament_id and created_by=v_user) then
    raise exception 'NOT_AUTHORIZED' using errcode='42501';
  end if;
  return (
    with pending as (
      select c.user_id,coalesce(nullif(btrim(p.nickname),''),'ผู้เล่น Golfgag') as nickname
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
$$;

create function public.set_golf_tournament_stroke_submission(p_tournament_id uuid,p_submit boolean,p_expected integer[]) returns jsonb language sql security invoker set search_path = '' as $$
  select golfgag_tournament_internal.set_golf_tournament_stroke_submission(p_tournament_id,p_submit,p_expected);
$$;
revoke all on function golfgag_tournament_internal.set_golf_tournament_stroke_submission(uuid,boolean,integer[]) from public, anon, authenticated;
revoke all on function public.set_golf_tournament_stroke_submission(uuid,boolean,integer[]) from public, anon, authenticated;
grant execute on function golfgag_tournament_internal.set_golf_tournament_stroke_submission(uuid,boolean,integer[]) to authenticated;
grant execute on function public.set_golf_tournament_stroke_submission(uuid,boolean,integer[]) to authenticated;

create function public.get_golf_tournament_stroke_pending_cards(p_tournament_id uuid,p_offset integer default 0) returns jsonb language sql stable security invoker set search_path = '' as $$
  select golfgag_tournament_internal.get_golf_tournament_stroke_pending_cards(p_tournament_id,p_offset);
$$;
revoke all on function golfgag_tournament_internal.get_golf_tournament_stroke_pending_cards(uuid,integer) from public, anon, authenticated;
revoke all on function public.get_golf_tournament_stroke_pending_cards(uuid,integer) from public, anon, authenticated;
grant execute on function golfgag_tournament_internal.get_golf_tournament_stroke_pending_cards(uuid,integer) to authenticated;
grant execute on function public.get_golf_tournament_stroke_pending_cards(uuid,integer) to authenticated;
