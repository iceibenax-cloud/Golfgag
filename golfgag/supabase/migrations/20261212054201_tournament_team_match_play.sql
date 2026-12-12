-- Team Match Play uses explicit match sides independent of tee groups and stroke-play team rosters.
-- Keep individual match rows compatible. A captain is the only scorekeeper for a side.
alter table golfgag_tournament_internal.matches
  add column name_a text, add column name_b text,
  add column team_rule text check (team_rule in ('four_ball','foursomes','scramble','aggregate'));
alter table golfgag_tournament_internal.match_players
  add column captain boolean not null default true,
  drop constraint match_players_match_id_side_key;
create unique index tournament_match_side_captain on golfgag_tournament_internal.match_players(match_id,side) where captain;

create or replace function golfgag_tournament_internal.get_golf_tournament_matches(p_tournament_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  v_event public.golf_tournaments%rowtype;
  v_user uuid := auth.uid();
  v_owner boolean;
begin
  if v_user is null or coalesce(auth.jwt()->>'is_anonymous','false')='true' then return null; end if;
  select * into v_event from public.golf_tournaments t where t.id=p_tournament_id
    and t.competition_type in ('individual','team') and t.competition_format='match_play' and t.scoring_method='match_play'
    and t.status in ('registration_open','registration_closed','in_progress','completed');
  if not found then return null; end if;
  v_owner := v_event.created_by=v_user;
  if not v_owner and not exists(select 1 from public.golf_tournament_registrations where tournament_id=p_tournament_id and user_id=v_user) then
    return null;
  end if;
  return jsonb_build_object(
    'status',v_event.status,'owner',v_owner,'team_size',case when v_event.competition_type='team' then coalesce((to_jsonb(v_event)->>'team_size')::integer,0) else 1 end,
    'course_holes',(select coalesce(sum(hole_count),0) from public.golf_tournament_layouts where tournament_id=p_tournament_id),
    'players',case when v_owner and v_event.status in ('registration_open','registration_closed') then coalesce((
      select jsonb_agg(jsonb_build_object('key',r.check_in_key,'name',coalesce(nullif(btrim(p.nickname),''),'ผู้เล่น Golfgag'))
        order by p.nickname,r.check_in_key)
      from public.golf_tournament_registrations r left join public.profiles p on p.id=r.user_id
      where r.tournament_id=p_tournament_id and r.checked_in_at is not null and not exists (
        select 1 from golfgag_tournament_internal.match_players mp where mp.tournament_id=p_tournament_id and mp.user_id=r.user_id)
    ),'[]'::jsonb) else '[]'::jsonb end,
    'matches',coalesce((
      select jsonb_agg(jsonb_build_object('id',m.id,'first_hole',m.first_hole,'holes',m.holes,'allow_draw',m.allow_draw,
        'outcomes',m.outcomes,'pending',m.pending,'proposed_by',m.proposed_by,'winner',m.winner,'finish',m.finish,
        'revision',m.revision,'side',me.side,'captain',coalesce(me.captain,false),
        'a',coalesce(m.name_a,nullif(btrim(pa.nickname),''),'ผู้เล่น Golfgag'),
        'b',coalesce(m.name_b,nullif(btrim(pb.nickname),''),'ผู้เล่น Golfgag'),
        'team_rule',m.team_rule,
        'members_a',case when m.name_a is not null then (
          select jsonb_agg(coalesce(nullif(btrim(p.nickname),''),'ผู้เล่น Golfgag') order by ma.captain desc,p.nickname nulls last)
          from golfgag_tournament_internal.match_players ma left join public.profiles p on p.id=ma.user_id
          where ma.match_id=m.id and ma.side=1) end,
        'members_b',case when m.name_b is not null then (
          select jsonb_agg(coalesce(nullif(btrim(p.nickname),''),'ผู้เล่น Golfgag') order by mb.captain desc,p.nickname nulls last)
          from golfgag_tournament_internal.match_players mb left join public.profiles p on p.id=mb.user_id
          where mb.match_id=m.id and mb.side=-1) end) order by a.match_id)
      from golfgag_tournament_internal.matches m
      join golfgag_tournament_internal.match_players a on a.match_id=m.id and a.side=1 and a.captain
      join golfgag_tournament_internal.match_players b on b.match_id=m.id and b.side=-1 and b.captain
      left join public.profiles pa on pa.id=a.user_id left join public.profiles pb on pb.id=b.user_id
      left join golfgag_tournament_internal.match_players me on me.match_id=m.id and me.user_id=v_user
      where m.tournament_id=p_tournament_id and (v_owner or v_event.status='completed'
        or (v_event.status='in_progress' and me.side is not null))
    ),'[]'::jsonb)
  );
end;
$$;

create or replace function golfgag_tournament_internal.set_golf_tournament_match(p_tournament_id uuid,p_action text,p_args jsonb)
returns boolean language plpgsql security definer set search_path='' as $$
declare
  v_event public.golf_tournaments%rowtype;
  v_match golfgag_tournament_internal.matches%rowtype;
  v_user uuid := auth.uid();
  v_id uuid;
  v_a uuid;
  v_b uuid;
  v_a_members uuid[];
  v_b_members uuid[];
  v_size integer;
  v_name_a text;
  v_name_b text;
  v_team_rule text;
  v_owner boolean;
  v_holes integer;
  v_first integer;
  v_side integer;
  v_result integer;
  v_margin integer;
  v_left integer;
  v_outcomes integer[];
  v_winner integer;
  v_finish text;
begin
  if v_user is null or coalesce(auth.jwt()->>'is_anonymous','false')='true' then
    raise exception 'NOT_AUTHORIZED' using errcode='42501';
  end if;
  -- Lifecycle, check-in and enrollment all serialize on the event row.
  select * into v_event from public.golf_tournaments t where t.id=p_tournament_id and t.competition_type in ('individual','team')
    and t.competition_format='match_play' and t.scoring_method='match_play' for update;
  if not found then raise exception 'NOT_AUTHORIZED' using errcode='42501'; end if;
  v_owner := v_event.created_by=v_user;
  v_size := case when v_event.competition_type='team' then coalesce((to_jsonb(v_event)->>'team_size')::integer,0) else 1 end;
  if v_size not between 1 and 4 or (v_event.competition_type='team' and v_size<2) then
    raise exception 'INVALID_TEAM_SIZE';
  end if;
  if p_action in ('pair','remove','start','publish') then
    if not v_owner then raise exception 'NOT_AUTHORIZED' using errcode='42501'; end if;
    if p_action='publish' then
      if v_event.status<>'in_progress' or not exists(select 1 from golfgag_tournament_internal.matches where tournament_id=p_tournament_id)
        or exists(select 1 from golfgag_tournament_internal.matches where tournament_id=p_tournament_id and finish is null)
      then raise exception 'MATCHES_NOT_FINAL'; end if;
      update public.golf_tournaments set status='completed',updated_at=clock_timestamp() where id=p_tournament_id;
      return true;
    end if;
    if v_event.status not in ('registration_open','registration_closed')
      or v_event.tournament_date is distinct from (now() at time zone 'Asia/Bangkok')::date then
      raise exception 'MATCH_SETUP_CLOSED';
    end if;
    if p_action='remove' then
      delete from golfgag_tournament_internal.matches where id=(p_args->>'id')::uuid and tournament_id=p_tournament_id;
      if not found then raise exception 'MATCH_CHANGED'; end if;
      return true;
    end if;
    select sum(hole_count)::integer into v_holes from public.golf_tournament_layouts where tournament_id=p_tournament_id;
    if v_holes is null or v_holes not in (9,18,27,36) then raise exception 'INVALID_LAYOUT'; end if;
    if p_action='pair' then
      v_first := (p_args->>'first_hole')::integer;
      if v_first is null or v_first not between 1 and v_holes then raise exception 'INVALID_LAYOUT'; end if;
      if v_size>1 then
        if jsonb_typeof(p_args->'members_a') is distinct from 'array' or jsonb_typeof(p_args->'members_b') is distinct from 'array' then
          raise exception 'INVALID_PAIR';
        end if;
        if jsonb_array_length(p_args->'members_a')<>v_size or jsonb_array_length(p_args->'members_b')<>v_size then
          raise exception 'INVALID_PAIR';
        end if;
        v_name_a:=nullif(btrim(p_args->>'name_a'),'');
        v_name_b:=nullif(btrim(p_args->>'name_b'),'');
        if v_name_a is null or v_name_b is null or lower(v_name_a)=lower(v_name_b)
          or char_length(v_name_a)>48 or char_length(v_name_b)>48
          or exists (select 1 from golfgag_tournament_internal.matches ex where ex.tournament_id=p_tournament_id
            and (lower(ex.name_a) in (lower(v_name_a),lower(v_name_b)) or lower(ex.name_b) in (lower(v_name_a),lower(v_name_b))))
        then raise exception 'INVALID_TEAM_NAMES'; end if;
        select array_agg(r.user_id order by k.i) into v_a_members
        from jsonb_array_elements_text(p_args->'members_a') with ordinality k(key,i)
        join public.golf_tournament_registrations r on r.check_in_key=k.key::uuid and r.checked_in_at is not null and r.tournament_id=p_tournament_id;
        select array_agg(r.user_id order by k.i) into v_b_members
        from jsonb_array_elements_text(p_args->'members_b') with ordinality k(key,i)
        join public.golf_tournament_registrations r on r.check_in_key=k.key::uuid and r.checked_in_at is not null and r.tournament_id=p_tournament_id;
        if cardinality(v_a_members) is distinct from v_size or cardinality(v_b_members) is distinct from v_size or
          (select count(distinct x) from unnest(v_a_members||v_b_members) x)<>2*v_size or
          exists(select 1 from golfgag_tournament_internal.match_players where tournament_id=p_tournament_id and user_id=any(v_a_members||v_b_members))
        then raise exception 'INVALID_PAIR'; end if;
        insert into golfgag_tournament_internal.matches(tournament_id,first_hole,name_a,name_b)
          values (p_tournament_id,v_first,v_name_a,v_name_b) returning id into v_id;
        insert into golfgag_tournament_internal.match_players(tournament_id,match_id,user_id,side,captain)
          select p_tournament_id,v_id,u,1,i=1 from unnest(v_a_members) with ordinality a(u,i)
          union all select p_tournament_id,v_id,u,-1,i=1 from unnest(v_b_members) with ordinality b(u,i);
        return true;
      end if;
      select user_id into v_a from public.golf_tournament_registrations where tournament_id=p_tournament_id
        and check_in_key=(p_args->>'a')::uuid and checked_in_at is not null;
      select user_id into v_b from public.golf_tournament_registrations where tournament_id=p_tournament_id
        and check_in_key=(p_args->>'b')::uuid and checked_in_at is not null;
      if v_a is null or v_b is null or v_a=v_b or exists(select 1 from golfgag_tournament_internal.match_players
        where tournament_id=p_tournament_id and user_id in (v_a,v_b)) then raise exception 'INVALID_PAIR'; end if;
      insert into golfgag_tournament_internal.matches(tournament_id,first_hole) values (p_tournament_id,v_first) returning id into v_id;
      insert into golfgag_tournament_internal.match_players(tournament_id,match_id,user_id,side)
        values (p_tournament_id,v_id,v_a,1),(p_tournament_id,v_id,v_b,-1);
      return true;
    end if;
    if not exists(select 1 from golfgag_tournament_internal.matches where tournament_id=p_tournament_id)
      or exists(select 1 from golfgag_tournament_internal.matches where tournament_id=p_tournament_id and first_hole>v_holes)
      or exists(select 1 from public.golf_tournament_registrations r where r.tournament_id=p_tournament_id and r.checked_in_at is not null
        and not exists(select 1 from golfgag_tournament_internal.match_players m where m.tournament_id=p_tournament_id and m.user_id=r.user_id))
      or exists(select 1 from golfgag_tournament_internal.match_players m where m.tournament_id=p_tournament_id
        and not exists(select 1 from public.golf_tournament_registrations r where r.tournament_id=p_tournament_id and r.user_id=m.user_id and r.checked_in_at is not null))
    then raise exception 'INVALID_PAIR'; end if;
    if jsonb_typeof(p_args->'allow_draw') is distinct from 'boolean' then raise exception 'MATCH_TERMS_REQUIRED'; end if;
    if v_size>1 then
      v_team_rule:=p_args->>'team_rule';
      if v_team_rule is null or v_team_rule not in ('four_ball','foursomes','scramble','aggregate')
        or (v_size<>2 and v_team_rule in ('four_ball','foursomes')) then raise exception 'MATCH_TERMS_REQUIRED'; end if;
    end if;
    update golfgag_tournament_internal.matches set holes=v_holes,allow_draw=(p_args->>'allow_draw')::boolean,team_rule=v_team_rule
      where tournament_id=p_tournament_id;
    update public.golf_tournaments set status='in_progress',updated_at=clock_timestamp() where id=p_tournament_id;
    return true;
  end if;
  select m.id,mp.side into v_id,v_side from golfgag_tournament_internal.matches m
  join golfgag_tournament_internal.match_players mp on mp.match_id=m.id
  where m.id=(p_args->>'id')::uuid and m.tournament_id=p_tournament_id and mp.user_id=v_user and mp.captain;
  if not found then raise exception 'NOT_AUTHORIZED' using errcode='42501'; end if;
  select * into v_match from golfgag_tournament_internal.matches where id=v_id for update;
  if v_event.status<>'in_progress' or v_match.finish is not null then raise exception 'MATCH_CLOSED'; end if;
  if v_match.revision is distinct from (p_args->>'revision')::integer then raise exception 'MATCH_CHANGED'; end if;
  if p_action='concede_match' then
    update golfgag_tournament_internal.matches set finish='concession',winner=-v_side,pending=null,proposed_by=null,revision=revision+1 where id=v_id;
    return true;
  elsif p_action='propose' then
    v_result := (p_args->>'result')::integer;
    if v_result is null or v_result not in (-1,0,1) or v_match.pending is not null then raise exception 'INVALID_PROPOSAL'; end if;
    update golfgag_tournament_internal.matches set pending=v_result,proposed_by=v_side,revision=revision+1 where id=v_id;
    return true;
  elsif p_action='reject' then
    if v_match.pending is null then raise exception 'INVALID_PROPOSAL'; end if;
    update golfgag_tournament_internal.matches set pending=null,proposed_by=null,revision=revision+1 where id=v_id;
    return true;
  elsif p_action='accept' then
    if v_match.pending is null or v_match.proposed_by=v_side then raise exception 'INVALID_PROPOSAL'; end if;
    v_result := v_match.pending;
  elsif p_action='concede_hole' then
    if v_match.pending is not null then raise exception 'INVALID_PROPOSAL'; end if;
    v_result := -v_side;
  else
    raise exception 'INVALID_ACTION';
  end if;
  v_outcomes := array_append(v_match.outcomes,v_result);
  select coalesce(sum(s),0)::integer into v_margin from unnest(v_outcomes) as s;
  v_left := greatest(0,v_match.holes-cardinality(v_outcomes));
  if abs(v_margin)>v_left then
    v_winner := sign(v_margin)::integer;
    v_finish := 'decided';
  elsif v_left=0 and v_match.allow_draw then
    v_winner := 0;
    v_finish := 'draw';
  end if;
  update golfgag_tournament_internal.matches set outcomes=v_outcomes,pending=null,proposed_by=null,
    winner=v_winner,finish=v_finish,revision=revision+1 where id=v_id;
  return true;
end;
$$;

