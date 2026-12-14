alter table public.golf_ranked_round_caps
  add column player_ids uuid[], add column rank_units integer[],
  add column turbo boolean not null default false, add column revision integer not null default 0;
alter table public.casual_ranked_round_caps
  add column player_ids uuid[], add column rank_units integer[],
  add column turbo boolean not null default false, add column revision integer not null default 0;

grant update (player_ids, rank_units, turbo)
  on public.golf_ranked_round_caps, public.casual_ranked_round_caps to authenticated;

-- Protect direct authorized writes as well as writes through the RPC.
create function public.validate_ranked_shared_rules()
returns trigger
language plpgsql security invoker
set search_path = ''
as $$
declare
  n integer;
  found_count integer;
begin
  if tg_op = 'INSERT' then new.revision := 1;
  else new.revision := old.revision + 1;
  end if;
  if new.player_ids is null and new.rank_units is null and not new.turbo then
    return new; -- Legacy cap-only rows retain compatible defaults.
  end if;
  n := cardinality(new.player_ids);
  if n is null or n not between 2 and 32
    or new.rank_units is null or cardinality(new.rank_units) <> n
    or array_ndims(new.player_ids) <> 1 or array_ndims(new.rank_units) <> 1
    or array_lower(new.player_ids, 1) <> 1 or array_lower(new.rank_units, 1) <> 1
    or (select count(distinct id) from unnest(new.player_ids) ids(id)) <> n
    or exists (select 1 from generate_series(1,n) i where new.rank_units[i] is null
      or new.rank_units[i] not between -999 and 999
      or (i > 1 and new.rank_units[i] > new.rank_units[i-1]))
    or new.rank_units[1] <= 0 or new.rank_units[n] >= 0
    or (select sum(u) from unnest(new.rank_units) units(u)) <> 0 then
    raise exception 'Invalid ranked round rules' using errcode = '22023';
  end if;
  if tg_table_name = 'golf_ranked_round_caps' then
    select count(*) into found_count from public.golf_round_players p
    where p.round_id = new.round_id and p.id = any(new.player_ids);
  else
    select count(*) into found_count from public.casual_round_players p
    where p.round_id = new.round_id and p.id = any(new.player_ids);
  end if;
  if found_count <> n then
    raise exception 'Ranked players must belong to the round' using errcode = '22023';
  end if;
  return new;
end
$$;
revoke all on function public.validate_ranked_shared_rules() from public, anon, authenticated;
create trigger ranked_shared_rules_validate before insert or update on public.golf_ranked_round_caps
  for each row execute function public.validate_ranked_shared_rules();
create trigger ranked_shared_rules_validate before insert or update on public.casual_ranked_round_caps
  for each row execute function public.validate_ranked_shared_rules();

create function public.get_ranked_round_rules(p_round_id uuid, p_scope text)
returns table(cap_satang integer, can_edit boolean, player_ids uuid[], rank_units integer[], turbo boolean, revision integer)
language sql stable security invoker set search_path = ''
as $$
  select coalesce(c.cap_satang, 8000), coalesce(r.created_by = (select auth.uid()), false),
    c.player_ids, c.rank_units, coalesce(c.turbo,false), coalesce(c.revision,0)
  from public.golf_rounds r left join public.golf_ranked_round_caps c on c.round_id = r.id
  where p_scope = 'group' and r.id = p_round_id
  union all
  select coalesce(c.cap_satang, 8000), true,
    c.player_ids, c.rank_units, coalesce(c.turbo,false), coalesce(c.revision,0)
  from public.casual_rounds r left join public.casual_ranked_round_caps c on c.round_id = r.id
  where p_scope = 'casual' and r.id = p_round_id and r.user_id = (select auth.uid());
$$;

create function public.set_ranked_round_rules(
  p_round_id uuid, p_scope text, p_cap_satang integer, p_player_ids uuid[],
  p_rank_units integer[], p_turbo boolean, p_expected_revision integer
)
returns integer
language plpgsql security invoker set search_path = ''
as $$
declare
  v_revision integer;
begin
  if p_expected_revision is null or p_expected_revision < 0 or p_cap_satang is null
    or p_cap_satang not between 0 and 99999999
    or p_player_ids is null or p_rank_units is null or p_turbo is null then
    raise exception 'Invalid ranked round rules' using errcode = '22023';
  end if;
  if p_scope = 'group' then
    if not exists (select 1 from public.golf_rounds where id=p_round_id and created_by=(select auth.uid())) then
      raise exception 'Only the round creator can set rules' using errcode = '42501';
    end if;
    insert into public.golf_ranked_round_caps as c(round_id, cap_satang, player_ids, rank_units, turbo)
      values(p_round_id,p_cap_satang,p_player_ids,p_rank_units,p_turbo)
      on conflict(round_id) do update set cap_satang=excluded.cap_satang,
        player_ids=excluded.player_ids, rank_units=excluded.rank_units, turbo=excluded.turbo
      where c.revision=p_expected_revision
      returning revision into v_revision;
  elsif p_scope = 'casual' then
    if not exists (select 1 from public.casual_rounds where id=p_round_id and user_id=(select auth.uid())) then
      raise exception 'Only the round creator can set rules' using errcode = '42501';
    end if;
    insert into public.casual_ranked_round_caps as c(round_id, cap_satang, player_ids, rank_units, turbo)
      values(p_round_id,p_cap_satang,p_player_ids,p_rank_units,p_turbo)
      on conflict(round_id) do update set cap_satang=excluded.cap_satang,
        player_ids=excluded.player_ids, rank_units=excluded.rank_units, turbo=excluded.turbo
      where c.revision=p_expected_revision
      returning revision into v_revision;
  else
    raise exception 'Invalid round scope' using errcode = '22023';
  end if;
  if v_revision is null then
    raise exception 'Ranked rules were updated; reload' using errcode = '40001';
  end if;
  return v_revision;
end
$$;

revoke all on function public.get_ranked_round_rules(uuid,text),
  public.set_ranked_round_rules(uuid,text,integer,uuid[],integer[],boolean,integer)
  from public, anon, authenticated;
grant execute on function public.get_ranked_round_rules(uuid,text),
  public.set_ranked_round_rules(uuid,text,integer,uuid[],integer[],boolean,integer)
  to authenticated;
