-- Additive change: old clients default to 20 baht and cannot overwrite the rate.
alter table public.golf_ranked_round_caps
  add column unit_satang integer not null default 2000 check (unit_satang between 1 and 100000);
alter table public.casual_ranked_round_caps
  add column unit_satang integer not null default 2000 check (unit_satang between 1 and 100000);

grant update (unit_satang) on public.golf_ranked_round_caps, public.casual_ranked_round_caps to authenticated;

create function public.get_ranked_round_terms(p_round_id uuid, p_scope text)
returns table(cap_satang integer, can_edit boolean, player_ids uuid[], rank_units integer[], turbo boolean, revision integer, unit_satang integer)
language sql stable security invoker set search_path = ''
as $$
  select coalesce(c.cap_satang, 8000), coalesce(r.created_by = (select auth.uid()), false),
    c.player_ids, c.rank_units, coalesce(c.turbo,false), coalesce(c.revision,0), coalesce(c.unit_satang,2000)
  from public.golf_rounds r left join public.golf_ranked_round_caps c on c.round_id = r.id
  where p_scope = 'group' and r.id = p_round_id
  union all
  select coalesce(c.cap_satang, 8000), true,
    c.player_ids, c.rank_units, coalesce(c.turbo,false), coalesce(c.revision,0), coalesce(c.unit_satang,2000)
  from public.casual_rounds r left join public.casual_ranked_round_caps c on c.round_id = r.id
  where p_scope = 'casual' and r.id = p_round_id and r.user_id = (select auth.uid());
$$;

create function public.set_ranked_round_terms(
  p_round_id uuid, p_scope text, p_cap_satang integer, p_player_ids uuid[],
  p_rank_units integer[], p_turbo boolean, p_expected_revision integer, p_unit_satang integer
)
returns integer
language plpgsql security invoker set search_path = ''
as $$
declare
  v_revision integer;
begin
  if p_expected_revision is null or p_expected_revision < 0 or p_cap_satang is null
    or p_cap_satang not between 0 and 99999999
    or p_unit_satang is null or p_unit_satang not between 1 and 100000
    or p_player_ids is null or p_rank_units is null or p_turbo is null then
    raise exception 'Invalid ranked round rules' using errcode = '22023';
  end if;
  if p_scope = 'group' then
    if not exists (select 1 from public.golf_rounds where id=p_round_id and created_by=(select auth.uid())) then
      raise exception 'Only the round creator can set rules' using errcode = '42501';
    end if;
    insert into public.golf_ranked_round_caps as c(round_id, cap_satang, player_ids, rank_units, turbo, unit_satang)
      select p_round_id,p_cap_satang,p_player_ids,p_rank_units,p_turbo,p_unit_satang
      where p_expected_revision=0 or exists (
        select 1 from public.golf_ranked_round_caps where round_id=p_round_id
      )
      on conflict(round_id) do update set cap_satang=excluded.cap_satang,
        player_ids=excluded.player_ids, rank_units=excluded.rank_units, turbo=excluded.turbo,
        unit_satang=excluded.unit_satang
      where c.revision=p_expected_revision
      returning revision into v_revision;
  elsif p_scope = 'casual' then
    if not exists (select 1 from public.casual_rounds where id=p_round_id and user_id=(select auth.uid())) then
      raise exception 'Only the round creator can set rules' using errcode = '42501';
    end if;
    insert into public.casual_ranked_round_caps as c(round_id, cap_satang, player_ids, rank_units, turbo, unit_satang)
      select p_round_id,p_cap_satang,p_player_ids,p_rank_units,p_turbo,p_unit_satang
      where p_expected_revision=0 or exists (
        select 1 from public.casual_ranked_round_caps where round_id=p_round_id
      )
      on conflict(round_id) do update set cap_satang=excluded.cap_satang,
        player_ids=excluded.player_ids, rank_units=excluded.rank_units, turbo=excluded.turbo,
        unit_satang=excluded.unit_satang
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

revoke all on function public.get_ranked_round_terms(uuid,text),
  public.set_ranked_round_terms(uuid,text,integer,uuid[],integer[],boolean,integer,integer)
  from public, anon, authenticated;
grant execute on function public.get_ranked_round_terms(uuid,text),
  public.set_ranked_round_terms(uuid,text,integer,uuid[],integer[],boolean,integer,integer)
  to authenticated;
