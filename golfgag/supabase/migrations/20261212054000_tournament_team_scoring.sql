-- Team membership is independent of tee groups. Only the first appointed member records the side's card.
create table golfgag_tournament_internal.team_rounds (
  tournament_id uuid primary key references public.golf_tournaments(id) on delete cascade,
  pars integer[] not null, stroke_indexes integer[], peoria_holes integer[], started_at timestamptz not null,
  closed_at timestamptz, published_at timestamptz
);
create table golfgag_tournament_internal.team_cards (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  tournament_id uuid not null references public.golf_tournaments(id) on delete cascade,
  name text not null, member_ids uuid[] not null, handicaps integer[] not null,
  holes jsonb not null default '{}'::jsonb, revision integer not null default 0, submitted_at timestamptz
);
create index on golfgag_tournament_internal.team_cards(tournament_id);
create table golfgag_tournament_internal.team_amendments (
  card_id uuid references golfgag_tournament_internal.team_cards(id) on delete cascade,
  amended_at timestamptz not null default now(), hole integer not null, before_strokes jsonb,
  after_strokes jsonb not null, reason text not null
);
alter table golfgag_tournament_internal.team_rounds enable row level security;
alter table golfgag_tournament_internal.team_cards enable row level security;
alter table golfgag_tournament_internal.team_amendments enable row level security;
revoke all on golfgag_tournament_internal.team_rounds,golfgag_tournament_internal.team_cards,golfgag_tournament_internal.team_amendments from public, anon, authenticated;

create function golfgag_tournament_internal.team_scorecard_snapshot(p_event uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  u uuid:=auth.uid(); e public.golf_tournaments%rowtype; rr golfgag_tournament_internal.team_rounds%rowtype;
  own boolean; card jsonb; teams jsonb; player_list jsonb; results jsonb;
begin
  if u is null or coalesce(auth.jwt()->>'is_anonymous','false')='true' then return null; end if;
  select * into e from public.golf_tournaments where id=p_event and competition_type='team'
    and ((competition_format in ('scramble','four_ball','foursomes','stroke_play') and scoring_method in ('gross','net'))
      or (competition_format='stableford' and scoring_method='stableford')
      or (competition_format='stroke_play' and scoring_method in ('system_36','double_peoria')))
    and status in ('registration_open','registration_closed','in_progress','completed');
  if not found then return null; end if;
  own:=e.created_by=u;
  if not own and not exists (select 1 from public.golf_tournament_registrations where tournament_id=p_event and user_id=u) then return null; end if;
  select * into rr from golfgag_tournament_internal.team_rounds where tournament_id=p_event;

  if own or rr.started_at is not null then
    select jsonb_build_object('id',c.id,'name',c.name,'revision',c.revision,'holes',c.holes,
      'submitted',c.submitted_at is not null,'captain',c.member_ids[1]=u,
      'names',(select jsonb_agg(coalesce(p.nickname,'ผู้เล่น Golfgag') order by mem.pos)
        from unnest(c.member_ids) with ordinality mem(uid,pos) left join public.profiles p on p.id=mem.uid))
      into card from golfgag_tournament_internal.team_cards c where c.tournament_id=p_event and u=any(c.member_ids);
  end if;
  if own then
    if rr.started_at is null then
      select coalesce(jsonb_agg(jsonb_build_object('key',r.check_in_key,'name',coalesce(p.nickname,'ผู้เล่น Golfgag'))
        order by p.nickname,r.check_in_key),'[]'::jsonb) into player_list
        from public.golf_tournament_registrations r left join public.profiles p on p.id=r.user_id
        where r.tournament_id=p_event and r.checked_in_at is not null;
    end if;
    select coalesce(jsonb_agg(jsonb_build_object('id',c.id,'name',c.name,'revision',c.revision,'holes',c.holes,
      'handicaps',c.handicaps,'submitted',c.submitted_at is not null,
      'members',(select jsonb_agg(r.check_in_key order by m.pos) from unnest(c.member_ids) with ordinality m(uid,pos)
        left join public.golf_tournament_registrations r on r.user_id=m.uid and r.tournament_id=p_event),
      'names',(select jsonb_agg(coalesce(p.nickname,'ผู้เล่น Golfgag') order by m.pos)
        from unnest(c.member_ids) with ordinality m(uid,pos) left join public.profiles p on p.id=m.uid)
    ) order by c.name,c.id),'[]'::jsonb) into teams from golfgag_tournament_internal.team_cards c where c.tournament_id=p_event;
  end if;

  if rr.started_at is not null and (own or rr.published_at is not null)
    and (e.scoring_method<>'double_peoria' or rr.closed_at is not null) then
    with totals as (
      select c.id,c.name,c.submitted_at is not null as submitted,
        (select count(*) from jsonb_object_keys(c.holes)) as holes_played,
        sum(score.gross)::integer as gross,sum(score.points)::integer as points,
        case when e.competition_format='four_ball' and e.scoring_method='net' then sum(score.net)::integer
          when e.scoring_method='net' then sum(score.gross)::integer-c.handicaps[1]
          when e.scoring_method in ('system_36','double_peoria') then
            sum(score.gross)::integer-(select sum(
              case when e.scoring_method='system_36' then golfgag_tournament_internal.system_36_allowance(rr.pars,player.strokes)
                else golfgag_tournament_internal.double_peoria_allowance(rr.pars,player.strokes,rr.peoria_holes) end)
              from generate_subscripts(c.member_ids,1) member_index
              cross join lateral (select array_agg((c.holes->h::text->(member_index-1))::integer order by h) as strokes
                from generate_series(1,cardinality(rr.pars)) h) player
            )::integer
          else sum(score.gross)::integer end as net
      from golfgag_tournament_internal.team_cards c
      left join lateral (
        select case when e.competition_format='stroke_play' then sum(d.n) else min(d.n) end as gross,
          sum(case when d.n is null then 0 else greatest(0,2+rr.pars[h.k::integer]-d.n) end) as points,
          min(d.n-case when rr.stroke_indexes is null then 0 when c.handicaps[d.pos::integer]>=0 then
            c.handicaps[d.pos::integer]/cardinality(rr.pars) +
            case when rr.stroke_indexes[h.k::integer]<=c.handicaps[d.pos::integer]%cardinality(rr.pars) then 1 else 0 end
          else -((abs(c.handicaps[d.pos::integer])/cardinality(rr.pars)) +
            case when rr.stroke_indexes[h.k::integer]>cardinality(rr.pars)-(abs(c.handicaps[d.pos::integer])%cardinality(rr.pars)) then 1 else 0 end)
          end) as net
        from jsonb_each(c.holes) h(k,a)
        cross join lateral (
          select nullif(t.value #>> '{}','pickup')::integer as n,t.pos from jsonb_array_elements(h.a) with ordinality t(value,pos)
        ) d group by h.k
      ) score on true
      where c.tournament_id=p_event group by c.id
    ), ranks as (
      select id,rank() over(order by case when e.competition_format='stableford' then -points else net end) as place from totals where holes_played=cardinality(rr.pars) and submitted
    )
    select coalesce(jsonb_agg(jsonb_build_object('name',t.name,'holes_played',t.holes_played,'place',rk.place,
       'gross',case when rk.place is not null and e.competition_format<>'stableford' then t.gross end,
       'points',case when rk.place is not null and e.competition_format='stableford' then t.points end,
       'net',case when rk.place is not null and e.scoring_method in ('net','system_36','double_peoria') then t.net end)
       order by rk.place nulls last,t.name,t.id),'[]'::jsonb) into results
      from totals t left join ranks rk using(id) where own or rk.place is not null;
  end if;

  return jsonb_build_object('owner',own,'format',e.competition_format,'scoring',e.scoring_method,
    'size',e.team_size,'status',e.status,'pars',rr.pars,'players',player_list,'teams',teams,'card',card,
    'results',results,'published',rr.published_at is not null,
    'peoria_holes',case when rr.closed_at is not null and (own or rr.published_at is not null) then rr.peoria_holes end);
end;
$$;
create function golfgag_tournament_internal.team_scorecard_action(p_event uuid,p_operation text,p_args jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  u uuid:=auth.uid(); e public.golf_tournaments%rowtype; rr golfgag_tournament_internal.team_rounds%rowtype;
  c golfgag_tournament_internal.team_cards%rowtype; own boolean; v_card uuid; v_name text; v_reason text;
  v_keys uuid[]; v_members uuid[]; v_handicaps integer[]; v_pars integer[]; v_indexes integer[]; v_peoria_holes integer[];
  v_hole integer; v_scores jsonb; v_size integer; v_revision integer;
begin
  if u is null or coalesce(auth.jwt()->>'is_anonymous','false')='true' then raise exception 'NOT_AUTHORIZED' using errcode='42501'; end if;
  select * into e from public.golf_tournaments where id=p_event and competition_type='team'
    and ((competition_format in ('scramble','four_ball','foursomes','stroke_play') and scoring_method in ('gross','net'))
      or (competition_format='stableford' and scoring_method='stableford')
      or (competition_format='stroke_play' and scoring_method in ('system_36','double_peoria')))
    and status in ('registration_open','registration_closed','in_progress','completed') for update;
  if not found then raise exception 'NOT_AUTHORIZED' using errcode='42501'; end if;
  own:=e.created_by=u;
  select * into rr from golfgag_tournament_internal.team_rounds where tournament_id=p_event;
  if p_operation is null or p_operation not in ('save_team','drop_team','start','close','publish','hide','hole','submit','reopen','amend') then
    raise exception 'INVALID_ACTION';
  end if;
  if p_operation not in ('hole','submit','reopen') and not own then raise exception 'NOT_AUTHORIZED' using errcode='42501'; end if;
  if p_args?'id' then
    v_card:=(p_args->>'id')::uuid;
    select * into c from golfgag_tournament_internal.team_cards where id=v_card and tournament_id=p_event;
    if not found then raise exception 'NOT_AUTHORIZED' using errcode='42501'; end if;
  end if;

  if p_operation in ('save_team','drop_team') then
    if rr.started_at is not null or e.status not in ('registration_open','registration_closed') then raise exception 'TEAM_LOCKED'; end if;
    if p_operation='drop_team' then
      if c.id is null or c.revision is distinct from (p_args->>'revision')::integer then raise exception 'CHANGED'; end if;
      delete from golfgag_tournament_internal.team_cards where id=c.id;
    else
      if c.id is not null and c.revision is distinct from (p_args->>'revision')::integer then raise exception 'CHANGED'; end if;
      v_name:=nullif(btrim(p_args->>'name'),'');
      if v_name is null or length(v_name)>60 or v_name ~ '[[:cntrl:]]' then raise exception 'INVALID_TEAM_NAME'; end if;
      if exists(select 1 from golfgag_tournament_internal.team_cards where tournament_id=p_event and id is distinct from c.id and lower(name)=lower(v_name)) then raise exception 'INVALID_TEAM_NAME'; end if;
      v_size:=case when e.competition_format in ('four_ball','foursomes') then 2 else e.team_size end;
      if v_size is null or v_size not between 2 and 4 then raise exception 'INVALID_ROSTER'; end if;
      select array_agg(t.key::uuid order by pos) into v_keys from jsonb_array_elements_text(p_args->'members') with ordinality t(key,pos);
      if cardinality(v_keys) is distinct from v_size or (select count(distinct k) from unnest(v_keys) k)<>v_size then raise exception 'INVALID_ROSTER'; end if;
      select array_agg(r.user_id order by m.pos) into v_members from unnest(v_keys) with ordinality m(key,pos)
        join public.golf_tournament_registrations r on r.tournament_id=p_event and r.check_in_key=m.key and r.checked_in_at is not null;
      if cardinality(v_members) is distinct from v_size or exists(select 1 from golfgag_tournament_internal.team_cards
        where tournament_id=p_event and id is distinct from c.id and member_ids&&v_members) then raise exception 'INVALID_ROSTER'; end if;
      if e.scoring_method='net' then
        select array_agg(t.h::integer order by t.pos) into v_handicaps
          from jsonb_array_elements_text(p_args->'handicaps') with ordinality t(h,pos);
        if cardinality(v_handicaps) is distinct from (case when e.competition_format='four_ball' then 2 else 1 end)
          or exists(select 1 from unnest(v_handicaps) h where h is null or h not between -54 and 108) then raise exception 'INVALID_HANDICAP'; end if;
      else v_handicaps:=array[]::integer[];
      end if;
      if c.id is null then
        insert into golfgag_tournament_internal.team_cards(tournament_id,name,member_ids,handicaps) values(p_event,v_name,v_members,v_handicaps);
      else
        update golfgag_tournament_internal.team_cards set name=v_name,member_ids=v_members,handicaps=v_handicaps,revision=revision+1 where id=c.id;
      end if;
    end if;

  elsif p_operation='start' then
    if rr.started_at is not null or e.status not in ('registration_open','registration_closed')
      or e.tournament_date is distinct from (now() at time zone 'Asia/Bangkok')::date then raise exception 'INVALID_START'; end if;
    if not exists(select 1 from golfgag_tournament_internal.pairings_publications where tournament_id=p_event
      and pairings_version=golfgag_tournament_internal.pairings_version(p_event)) then raise exception 'PUBLISH_PAIRINGS_FIRST'; end if;
    if not exists(select 1 from golfgag_tournament_internal.team_cards where tournament_id=p_event)
      or exists(select 1 from public.golf_tournament_registrations r
        where r.tournament_id=p_event and r.checked_in_at is not null and
        (r.flight_number is null or not exists(select 1 from golfgag_tournament_internal.team_cards c0 where c0.tournament_id=p_event and r.user_id=any(c0.member_ids))))
      or exists(select 1 from golfgag_tournament_internal.team_cards c0 cross join lateral unnest(c0.member_ids) m(uid)
        where c0.tournament_id=p_event and not exists(select 1 from public.golf_tournament_registrations r
          where r.tournament_id=p_event and r.user_id=m.uid and r.checked_in_at is not null and r.flight_number is not null))
      then raise exception 'INVALID_ROSTER'; end if;
    select array_agg(x.par order by l.play_order,x.pos) into v_pars from public.golf_tournament_layouts l
      cross join lateral unnest(l.hole_pars) with ordinality x(par,pos) where l.tournament_id=p_event;
    if v_pars is null or cardinality(v_pars) not in (9,18,27,36)
      or exists(select 1 from unnest(v_pars) p where p is null or p not between 3 and 6) then raise exception 'INVALID_LAYOUT'; end if;
    if e.scoring_method in ('system_36','double_peoria') and cardinality(v_pars)<>18 then raise exception 'EIGHTEEN_REQUIRED'; end if;
    if e.scoring_method='double_peoria' then
      with excluded as (
        select distinct on ((h-1)/9,v_pars[h]) h
        from generate_series(1,18) h where v_pars[h] in (3,4,5)
        order by (h-1)/9,v_pars[h],random()
      )
      select array_agg(h order by h) into v_peoria_holes from generate_series(1,18) h
      where h not in (select excluded.h from excluded);
      if cardinality(v_peoria_holes)<>12 then raise exception 'DOUBLE_PEORIA_LAYOUT'; end if;
    end if;
    if e.competition_format='four_ball' and e.scoring_method='net' then
      select array_agg(t.h::integer order by t.pos) into v_indexes
        from jsonb_array_elements_text(p_args->'stroke_indexes') with ordinality t(h,pos);
      if cardinality(v_indexes) is distinct from cardinality(v_pars)
        or (select count(distinct n) from unnest(v_indexes) n where n between 1 and cardinality(v_pars)) <>cardinality(v_pars) then raise exception 'INVALID_INDEXES'; end if;
    end if;
    insert into golfgag_tournament_internal.team_rounds(tournament_id,pars,stroke_indexes,peoria_holes,started_at) values(p_event,v_pars,v_indexes,v_peoria_holes,now());
    update public.golf_tournaments set status='in_progress',updated_at=now() where id=p_event;

  elsif p_operation='close' then
    if rr.started_at is null or rr.closed_at is not null or e.status is distinct from 'in_progress' then raise exception 'ROUND_CLOSED'; end if;
    update golfgag_tournament_internal.team_rounds set closed_at=now() where tournament_id=p_event;
    update public.golf_tournaments set status='completed',updated_at=now() where id=p_event;

  elsif p_operation in ('publish','hide') then
    if rr.closed_at is null or e.status is distinct from 'completed' then raise exception 'ROUND_OPEN'; end if;
    if p_operation='publish' and not exists(select 1 from golfgag_tournament_internal.team_cards
      where tournament_id=p_event and submitted_at is not null) then raise exception 'NO_RESULTS'; end if;
    update golfgag_tournament_internal.team_rounds set published_at=case when p_operation='publish' then now() end where tournament_id=p_event;

  else
    if c.id is null then raise exception 'NOT_AUTHORIZED' using errcode='42501'; end if;
    if p_operation='amend' then
      if rr.closed_at is null or rr.published_at is not null then raise exception 'AMEND_LOCKED'; end if;
      v_reason:=nullif(btrim(p_args->>'reason'),'');
      if v_reason is null or length(v_reason)>300 then raise exception 'REASON_REQUIRED'; end if;
    else
      if c.member_ids[1] is distinct from u then raise exception 'NOT_AUTHORIZED' using errcode='42501'; end if;
      if rr.started_at is null or rr.closed_at is not null or e.status is distinct from 'in_progress' then raise exception 'ROUND_CLOSED'; end if;
      if p_operation='hole' and c.submitted_at is not null then raise exception 'CARD_SUBMITTED'; end if;
    end if;
    v_revision:=(p_args->>'revision')::integer;
    if v_revision is distinct from c.revision then raise exception 'CHANGED'; end if;
    if p_operation in ('submit','reopen') then
      if p_operation='submit' and (select count(*) from jsonb_object_keys(c.holes))<>cardinality(rr.pars) then raise exception 'INCOMPLETE'; end if;
      update golfgag_tournament_internal.team_cards set submitted_at=case when p_operation='submit' then now() end,revision=revision+1 where id=c.id;
    else
      v_hole:=(p_args->>'hole')::integer; v_scores:=p_args->'scores';
      v_size:=case when e.competition_format in ('four_ball','stroke_play','stableford') then cardinality(c.member_ids) else 1 end;
      if v_hole is null or v_hole not between 1 and cardinality(rr.pars)
        or jsonb_typeof(v_scores) is distinct from 'array' then raise exception 'INVALID_SCORE'; end if;
      if jsonb_array_length(v_scores)<>v_size
        or not exists(select 1 from jsonb_array_elements(v_scores) n where n<>'null'::jsonb)
        or exists(select 1 from jsonb_array_elements(v_scores) n where
          case when n='null'::jsonb then e.competition_format<>'four_ball'
            when n=to_jsonb('pickup'::text) then e.competition_format<>'stableford'
            when jsonb_typeof(n)<>'number' or n::text !~ '^[0-9]{1,2}$' then true
            else n::text::integer not between 1 and 30 end) then raise exception 'INVALID_SCORE'; end if;
      if p_operation='amend' then
        if not (c.holes ? v_hole::text) then raise exception 'INVALID_SCORE'; end if;
        insert into golfgag_tournament_internal.team_amendments(card_id,hole,before_strokes,after_strokes,reason)
          values(c.id,v_hole,c.holes->(v_hole::text),v_scores,v_reason);
      end if;
      update golfgag_tournament_internal.team_cards set holes=jsonb_set(holes,array[v_hole::text],v_scores),revision=revision+1 where id=c.id;
    end if;
  end if;
  return golfgag_tournament_internal.team_scorecard_snapshot(p_event);
end;
$$;

create function public.team_scorecard_snapshot(p_event uuid) returns jsonb language sql stable security invoker set search_path = '' as $$
 select golfgag_tournament_internal.team_scorecard_snapshot(p_event);
$$;
create function public.team_scorecard_action(p_event uuid,p_operation text,p_args jsonb) returns jsonb language sql security invoker set search_path = '' as $$
 select golfgag_tournament_internal.team_scorecard_action(p_event,p_operation,p_args);
$$;
revoke all on function public.team_scorecard_snapshot(uuid),public.team_scorecard_action(uuid,text,jsonb),
  golfgag_tournament_internal.team_scorecard_snapshot(uuid),golfgag_tournament_internal.team_scorecard_action(uuid,text,jsonb)
  from public,anon,authenticated;
grant execute on function public.team_scorecard_snapshot(uuid),public.team_scorecard_action(uuid,text,jsonb),
  golfgag_tournament_internal.team_scorecard_snapshot(uuid),golfgag_tournament_internal.team_scorecard_action(uuid,text,jsonb)
  to authenticated;
