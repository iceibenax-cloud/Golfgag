-- Organizer amendments are scoped to a closed, unpublished round and always audited.
alter table golfgag_tournament_internal.stroke_cards
  add column review_key uuid not null default pg_catalog.gen_random_uuid(),
  add constraint stroke_cards_review_key_unique unique(review_key);

create table golfgag_tournament_internal.stroke_amendments (
  amendment_id bigint generated always as identity primary key,
  review_key uuid not null references golfgag_tournament_internal.stroke_cards(review_key) on delete cascade,
  editor_user_id uuid references auth.users(id) on delete set null,
  hole integer not null check (hole between 1 and 36),
  previous_strokes integer check (previous_strokes between 1 and 30),
  new_strokes integer check (new_strokes between 1 and 30),
  reason text not null check (char_length(reason) between 3 and 200),
  changed_at timestamptz not null
);
create index stroke_amendments_review_idx
  on golfgag_tournament_internal.stroke_amendments(review_key,amendment_id desc);
alter table golfgag_tournament_internal.stroke_amendments enable row level security;
revoke all on golfgag_tournament_internal.stroke_amendments from public, anon, authenticated;

create function golfgag_tournament_internal.get_golf_tournament_stroke_review(
  p_tournament_id uuid,p_review_key uuid default null,p_offset integer default 0
)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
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
          select c.review_key,coalesce(nullif(btrim(p.nickname),''),'ผู้เล่น Golfgag') as name,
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
    'name',coalesce((select nullif(btrim(nickname),'') from public.profiles where id=v_card.user_id),'ผู้เล่น Golfgag'),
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
$$;

create function golfgag_tournament_internal.amend_golf_tournament_stroke(
  p_tournament_id uuid,p_review_key uuid,p_hole integer,p_expected integer,p_strokes integer,p_reason text
)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_event public.golf_tournaments%rowtype;
  v_round golfgag_tournament_internal.stroke_rounds%rowtype;
  v_card golfgag_tournament_internal.stroke_cards%rowtype;
  v_reason text := btrim(p_reason);
begin
  if v_user is null or coalesce(auth.jwt()->>'is_anonymous','false')='true' then
    raise exception 'NOT_AUTHORIZED' using errcode='42501';
  end if;
  -- Use the same exclusive lock as results publication.
  select * into v_event from public.golf_tournaments where id=p_tournament_id and created_by=v_user for update;
  if not found then raise exception 'NOT_AUTHORIZED' using errcode='42501'; end if;
  select * into v_round from golfgag_tournament_internal.stroke_rounds where tournament_id=p_tournament_id;
  if not found or v_event.status is distinct from 'completed' or v_round.closed_at is null then
    raise exception 'ROUND_NOT_CLOSED';
  end if;
  if v_round.results_published_at is not null then raise exception 'RESULTS_PUBLISHED'; end if;
  if v_reason is null or char_length(v_reason) not between 3 and 200 then raise exception 'REASON_REQUIRED'; end if;
  if p_hole is null or p_hole not between 1 and cardinality(v_round.pars)
    or (p_strokes is not null and p_strokes not between 1 and 30) then raise exception 'INVALID_STROKES'; end if;
  select * into v_card from golfgag_tournament_internal.stroke_cards
  where tournament_id=p_tournament_id and review_key=p_review_key for update;
  if not found then raise exception 'CARD_NOT_FOUND'; end if;
  if v_card.strokes[p_hole] is distinct from p_expected then raise exception 'SCORE_CHANGED'; end if;
  if v_card.strokes[p_hole] is not distinct from p_strokes then raise exception 'NO_CHANGE'; end if;

  update golfgag_tournament_internal.stroke_cards set strokes[p_hole]=p_strokes
    where tournament_id=p_tournament_id and review_key=p_review_key;
  insert into golfgag_tournament_internal.stroke_amendments
    (review_key,editor_user_id,hole,previous_strokes,new_strokes,reason,changed_at)
  values (p_review_key,v_user,p_hole,p_expected,p_strokes,v_reason,pg_catalog.clock_timestamp());
  return golfgag_tournament_internal.get_golf_tournament_stroke_review(p_tournament_id,p_review_key,0);
end;
$$;

create function public.get_golf_tournament_stroke_review(p_tournament_id uuid,p_review_key uuid default null,p_offset integer default 0) returns jsonb language sql stable security invoker set search_path = '' as $$
  select golfgag_tournament_internal.get_golf_tournament_stroke_review(p_tournament_id,p_review_key,p_offset);
$$;
revoke all on function golfgag_tournament_internal.get_golf_tournament_stroke_review(uuid,uuid,integer) from public, anon, authenticated;
revoke all on function public.get_golf_tournament_stroke_review(uuid,uuid,integer) from public, anon, authenticated;
grant execute on function golfgag_tournament_internal.get_golf_tournament_stroke_review(uuid,uuid,integer) to authenticated;
grant execute on function public.get_golf_tournament_stroke_review(uuid,uuid,integer) to authenticated;

create function public.amend_golf_tournament_stroke(p_tournament_id uuid,p_review_key uuid,p_hole integer,p_expected integer,p_strokes integer,p_reason text) returns jsonb language sql security invoker set search_path = '' as $$
  select golfgag_tournament_internal.amend_golf_tournament_stroke(p_tournament_id,p_review_key,p_hole,p_expected,p_strokes,p_reason);
$$;
revoke all on function golfgag_tournament_internal.amend_golf_tournament_stroke(uuid,uuid,integer,integer,integer,text) from public, anon, authenticated;
revoke all on function public.amend_golf_tournament_stroke(uuid,uuid,integer,integer,integer,text) from public, anon, authenticated;
grant execute on function golfgag_tournament_internal.amend_golf_tournament_stroke(uuid,uuid,integer,integer,integer,text) to authenticated;
grant execute on function public.amend_golf_tournament_stroke(uuid,uuid,integer,integer,integer,text) to authenticated;
