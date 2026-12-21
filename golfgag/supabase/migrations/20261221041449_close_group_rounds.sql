-- Existing rounds stay open. Only an explicit close archives a round.
alter table public.golf_rounds
  add column closed_at timestamptz,
  add column closed_by uuid,
  add column closed_hole_pars integer[],
  add constraint golf_round_closure_complete check (
    (closed_at is null and closed_by is null and closed_hole_pars is null)
    or (closed_at is not null and closed_by is not null
      and closed_hole_pars is not null and cardinality(closed_hole_pars) = hole_count)
  );

create index golf_rounds_open_group_play_idx
  on public.golf_rounds (group_id, play_date desc, created_at desc, id desc) where closed_at is null;
create index golf_rounds_closed_group_play_idx
  on public.golf_rounds (group_id, play_date desc, created_at desc, id desc) where closed_at is not null;

create schema if not exists golfgag_internal;
revoke all on schema golfgag_internal from public, anon, authenticated;
grant usage on schema golfgag_internal to authenticated;

create function golfgag_internal.guard_closed_golf_round()
returns trigger language plpgsql security invoker set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    if new.closed_at is not null or new.closed_by is not null or new.closed_hole_pars is not null then
      raise exception 'Use the close round action' using errcode = '42501';
    end if;
    return new;
  end if;

  if old.closed_at is not null then
    raise exception 'ROUND_CLOSED' using errcode = '55000';
  end if;
  if tg_op = 'DELETE' then return old; end if;

  if current_user in ('authenticated', 'anon') and (
    new.closed_at is distinct from old.closed_at or
    new.closed_by is distinct from old.closed_by or
    new.closed_hole_pars is distinct from old.closed_hole_pars
  ) then
    raise exception 'Use the close round action' using errcode = '42501';
  end if;
  return new;
end;
$$;
revoke all on function golfgag_internal.guard_closed_golf_round() from public, anon, authenticated;
create trigger guard_closed_golf_round
before insert or update or delete on public.golf_rounds
for each row execute function golfgag_internal.guard_closed_golf_round();

-- All writes, including older RPCs and clients, serialize against closing.
-- SECURITY DEFINER is needed to lock the parent even when the writer can only read it.
create function golfgag_internal.guard_closed_golf_round_child()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  v_before uuid;
  v_after uuid;
  v_parent record;
begin
  if tg_op <> 'INSERT' then v_before := old.round_id; end if;
  if tg_op <> 'DELETE' then v_after := new.round_id; end if;
  for v_parent in
    select r.closed_at from public.golf_rounds r
    where r.id in (v_before, v_after) order by r.id for share
  loop
    if v_parent.closed_at is not null then
      raise exception 'ROUND_CLOSED' using errcode = '55000';
    end if;
  end loop;
  -- A parent deleted by an authorized open-round deletion is invisible to its cascade.
  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;
revoke all on function golfgag_internal.guard_closed_golf_round_child() from public, anon, authenticated;
create trigger guard_closed_golf_round_scores before insert or update or delete on public.golf_round_scores
for each row execute function golfgag_internal.guard_closed_golf_round_child();
create trigger guard_closed_golf_round_players before insert or update or delete on public.golf_round_players
for each row execute function golfgag_internal.guard_closed_golf_round_child();
create trigger guard_closed_golf_round_layouts before insert or update or delete on public.golf_round_layouts
for each row execute function golfgag_internal.guard_closed_golf_round_child();
create trigger guard_closed_golf_ranked_rules before insert or update or delete on public.golf_ranked_round_caps
for each row execute function golfgag_internal.guard_closed_golf_round_child();

create function golfgag_internal.finish_golf_group_round(p_round_id uuid, p_group_id uuid, p_expected_missing integer)
returns table (closed_at timestamptz, missing_holes integer)
language plpgsql security definer set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_round public.golf_rounds%rowtype;
  v_missing integer;
  v_pars integer[];
  v_closed timestamptz;
begin
  if v_user is null or not exists (
    select 1 from public.golf_group_members m where m.group_id = p_group_id and m.user_id = v_user
  ) then
    raise exception 'Round access denied' using errcode = '42501';
  end if;

  select r.* into v_round from public.golf_rounds r
  where r.id = p_round_id and r.group_id = p_group_id
    and (r.created_by = v_user or exists (
      select 1 from public.golf_groups g where g.id = r.group_id and g.owner_id = v_user
    ))
  for update;
  if not found then raise exception 'Round access denied' using errcode = '42501'; end if;

  select count(*)::integer into v_missing
  from pg_catalog.generate_series(1,v_round.hole_count) as hole(n)
  where exists (
    select 1 from public.golf_round_players p
    where p.round_id = v_round.id and not exists (
      select 1 from public.golf_round_scores s where s.round_id = v_round.id and s.player_id = p.id
        and s.hole_number = hole.n and s.strokes > 0
    )
  ) or not exists (select 1 from public.golf_round_players p where p.round_id = v_round.id);

  if v_round.closed_at is not null or p_expected_missing is null then
    return query select v_round.closed_at, v_missing;
    return;
  end if;
  if v_missing <> p_expected_missing then
    raise exception 'ROUND_PROGRESS_CHANGED' using errcode = '40001';
  end if;

  select array(
    select coalesce(layout_par.par, 4)
    from pg_catalog.generate_series(1,v_round.hole_count) as hole(n)
    left join (
      select row_number() over (order by rl.play_order, slot.n) as position, l.hole_pars[slot.n] as par
      from public.golf_round_layouts rl
      join public.golf_course_layouts l on l.id = rl.golf_course_layout_id
      cross join lateral pg_catalog.generate_series(1, l.hole_count) as slot(n)
      where rl.round_id = v_round.id
    ) layout_par on layout_par.position = hole.n
    order by hole.n
  ) into v_pars;

  v_closed := clock_timestamp();
  update public.golf_rounds r set closed_at = v_closed, closed_by = v_user, closed_hole_pars = v_pars
  where r.id = v_round.id;
  return query select v_closed, v_missing;
end;
$$;
revoke all on function golfgag_internal.finish_golf_group_round(uuid, uuid, integer) from public, anon, authenticated;
grant execute on function golfgag_internal.finish_golf_group_round(uuid, uuid, integer) to authenticated;

-- Keep the API wrapper invoker-only. All elevated authorization is in the non-exposed schema.
create function public.finish_golf_group_round(p_round_id uuid, p_group_id uuid, p_expected_missing integer default null)
returns table (closed_at timestamptz, missing_holes integer)
language sql security invoker set search_path = ''
as $$
  select result.closed_at, result.missing_holes
  from golfgag_internal.finish_golf_group_round(p_round_id, p_group_id, p_expected_missing) result
$$;
revoke all on function public.finish_golf_group_round(uuid, uuid, integer) from public, anon, authenticated;
grant execute on function public.finish_golf_group_round(uuid, uuid, integer) to authenticated;

create function public.list_golf_group_round_history(p_group_id uuid, p_query text default '', p_offset integer default 0)
returns table (id uuid, round_name text, course_name text, play_date date, hole_count integer, round_type text, created_at timestamptz, closed_at timestamptz)
language sql stable security invoker set search_path = ''
as $$
  select r.id, r.round_name, r.course_name, r.play_date, r.hole_count, r.round_type, r.created_at, r.closed_at
  from public.golf_rounds r
  where r.group_id = p_group_id and r.closed_at is not null
    and (
      trim(coalesce(p_query, '')) = ''
      or strpos(lower(r.round_name), lower(left(trim(p_query), 100))) > 0
      or strpos(lower(r.course_name), lower(left(trim(p_query), 100))) > 0
    )
  order by r.play_date desc, r.created_at desc, r.id desc
  limit 13 offset greatest(coalesce(p_offset, 0), 0)
$$;
revoke all on function public.list_golf_group_round_history(uuid, text, integer) from public, anon, authenticated;
grant execute on function public.list_golf_group_round_history(uuid, text, integer) to authenticated;
