-- Scratch individual match play (R&A 3.2); host publishes the competition's final record.
create table golfgag_tournament_internal.matches (
  id uuid primary key default gen_random_uuid(),
  tournament_id uuid not null references public.golf_tournaments(id) on delete cascade,
  first_hole integer not null check (first_hole between 1 and 36),
  holes integer check (holes in (9,18,27,36)),
  allow_draw boolean,
  outcomes integer[] not null default array[]::integer[],
  pending integer check (pending in (-1,0,1)),
  proposed_by integer check (proposed_by in (-1,1)),
  winner integer check (winner in (-1,0,1)),
  finish text check (finish in ('decided','draw','concession')),
  revision integer not null default 0,
  unique (tournament_id,id)
);
create table golfgag_tournament_internal.match_players (
  tournament_id uuid not null,
  match_id uuid not null,
  user_id uuid not null references auth.users(id),
  side integer not null check (side in (-1,1)),
  primary key (tournament_id,user_id),
  unique (match_id,side),
  foreign key(tournament_id,match_id) references golfgag_tournament_internal.matches(tournament_id,id) on delete cascade
);
alter table golfgag_tournament_internal.matches enable row level security;
alter table golfgag_tournament_internal.match_players enable row level security;
revoke all on golfgag_tournament_internal.matches, golfgag_tournament_internal.match_players from public, anon, authenticated;

create function golfgag_tournament_internal.get_golf_tournament_matches(p_tournament_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  v_event public.golf_tournaments%rowtype;
  v_user uuid := auth.uid();
  v_owner boolean;
begin
  if v_user is null or coalesce(auth.jwt()->>'is_anonymous','false')='true' then return null; end if;
  select * into v_event from public.golf_tournaments t where t.id=p_tournament_id
    and t.competition_type='individual' and t.competition_format='match_play' and t.scoring_method='match_play'
    and t.status in ('registration_open','registration_closed','in_progress','completed');
  if not found then return null; end if;
  v_owner := v_event.created_by=v_user;
  if not v_owner and not exists(select 1 from public.golf_tournament_registrations where tournament_id=p_tournament_id and user_id=v_user) then
    return null;
  end if;
  return jsonb_build_object(
    'status',v_event.status,'owner',v_owner,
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
        'revision',m.revision,'side', case when a.user_id=v_user then 1 when b.user_id=v_user then -1 end,
        'a',coalesce(nullif(btrim(pa.nickname),''),'ผู้เล่น Golfgag'),
        'b',coalesce(nullif(btrim(pb.nickname),''),'ผู้เล่น Golfgag')) order by a.match_id)
      from golfgag_tournament_internal.matches m
      join golfgag_tournament_internal.match_players a on a.match_id=m.id and a.side=1
      join golfgag_tournament_internal.match_players b on b.match_id=m.id and b.side=-1
      left join public.profiles pa on pa.id=a.user_id left join public.profiles pb on pb.id=b.user_id
      where m.tournament_id=p_tournament_id and (v_owner or v_event.status='completed'
        or (v_event.status='in_progress' and v_user in (a.user_id,b.user_id)))
    ),'[]'::jsonb)
  );
end;
$$;

create function golfgag_tournament_internal.set_golf_tournament_match(p_tournament_id uuid,p_action text,p_args jsonb)
returns boolean language plpgsql security definer set search_path='' as $$
declare
  v_event public.golf_tournaments%rowtype;
  v_match golfgag_tournament_internal.matches%rowtype;
  v_user uuid := auth.uid();
  v_id uuid;
  v_a uuid;
  v_b uuid;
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
  select * into v_event from public.golf_tournaments t where t.id=p_tournament_id and t.competition_type='individual'
    and t.competition_format='match_play' and t.scoring_method='match_play' for update;
  if not found then raise exception 'NOT_AUTHORIZED' using errcode='42501'; end if;
  v_owner := v_event.created_by=v_user;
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
    update golfgag_tournament_internal.matches set holes=v_holes,allow_draw=(p_args->>'allow_draw')::boolean where tournament_id=p_tournament_id;
    update public.golf_tournaments set status='in_progress',updated_at=clock_timestamp() where id=p_tournament_id;
    return true;
  end if;
  select m.id,mp.side into v_id,v_side from golfgag_tournament_internal.matches m
  join golfgag_tournament_internal.match_players mp on mp.match_id=m.id
  where m.id=(p_args->>'id')::uuid and m.tournament_id=p_tournament_id and mp.user_id=v_user;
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

create function public.get_golf_tournament_matches(p_tournament_id uuid)
returns jsonb language sql stable security invoker set search_path='' as $$
  select golfgag_tournament_internal.get_golf_tournament_matches(p_tournament_id);
$$;
create function public.set_golf_tournament_match(p_tournament_id uuid,p_action text,p_args jsonb)
returns boolean language sql security invoker set search_path='' as $$
  select golfgag_tournament_internal.set_golf_tournament_match(p_tournament_id,p_action,p_args);
$$;
revoke all on function public.get_golf_tournament_matches(uuid), public.set_golf_tournament_match(uuid,text,jsonb),
  golfgag_tournament_internal.get_golf_tournament_matches(uuid), golfgag_tournament_internal.set_golf_tournament_match(uuid,text,jsonb)
  from public, anon, authenticated;
grant execute on function public.get_golf_tournament_matches(uuid), public.set_golf_tournament_match(uuid,text,jsonb),
  golfgag_tournament_internal.get_golf_tournament_matches(uuid), golfgag_tournament_internal.set_golf_tournament_match(uuid,text,jsonb)
  to authenticated;
