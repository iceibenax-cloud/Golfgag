-- A ranked-game cap belongs to a scorecard, not to the person opening it.
create table public.golf_ranked_round_caps (
  round_id uuid primary key references public.golf_rounds(id) on delete cascade,
  cap_satang integer not null check (cap_satang between 0 and 99999999)
);
create table public.casual_ranked_round_caps (
  round_id uuid primary key references public.casual_rounds(id) on delete cascade,
  cap_satang integer not null check (cap_satang between 0 and 99999999)
);

alter table public.golf_ranked_round_caps enable row level security;
alter table public.casual_ranked_round_caps enable row level security;

revoke all on public.golf_ranked_round_caps, public.casual_ranked_round_caps from public, anon, authenticated;
grant select, insert on public.golf_ranked_round_caps, public.casual_ranked_round_caps to authenticated;
grant update (cap_satang) on public.golf_ranked_round_caps, public.casual_ranked_round_caps to authenticated;

create policy ranked_group_cap_read on public.golf_ranked_round_caps for select to authenticated
using (exists (select 1 from public.golf_rounds r where r.id = golf_ranked_round_caps.round_id));
create policy ranked_group_cap_insert on public.golf_ranked_round_caps for insert to authenticated
with check (exists (select 1 from public.golf_rounds r where r.id = golf_ranked_round_caps.round_id and r.created_by = (select auth.uid())));
create policy ranked_group_cap_update on public.golf_ranked_round_caps for update to authenticated
using (exists (select 1 from public.golf_rounds r where r.id = golf_ranked_round_caps.round_id and r.created_by = (select auth.uid())))
with check (exists (select 1 from public.golf_rounds r where r.id = golf_ranked_round_caps.round_id and r.created_by = (select auth.uid())));

create policy ranked_casual_cap_read on public.casual_ranked_round_caps for select to authenticated
using (exists (select 1 from public.casual_rounds r where r.id = casual_ranked_round_caps.round_id and r.user_id = (select auth.uid())));
create policy ranked_casual_cap_insert on public.casual_ranked_round_caps for insert to authenticated
with check (exists (select 1 from public.casual_rounds r where r.id = casual_ranked_round_caps.round_id and r.user_id = (select auth.uid())));
create policy ranked_casual_cap_update on public.casual_ranked_round_caps for update to authenticated
using (exists (select 1 from public.casual_rounds r where r.id = casual_ranked_round_caps.round_id and r.user_id = (select auth.uid())))
with check (exists (select 1 from public.casual_rounds r where r.id = casual_ranked_round_caps.round_id and r.user_id = (select auth.uid())));

-- The group owner can edit round details but cannot turn themselves into its creator.
create function public.keep_golf_round_creator()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if new.created_by is distinct from old.created_by and auth.uid() is not null then
    raise exception 'The original round creator cannot be changed' using errcode = '42501';
  end if;
  return new;
end
$$;
revoke all on function public.keep_golf_round_creator() from public, anon, authenticated;
create trigger keep_golf_round_creator
before update of created_by on public.golf_rounds
for each row execute function public.keep_golf_round_creator();

create function public.get_ranked_round_cap(p_round_id uuid, p_scope text)
returns table(cap_satang integer, can_edit boolean)
language sql stable
security invoker
set search_path = ''
as $$
  select coalesce(c.cap_satang, 8000), coalesce(r.created_by = (select auth.uid()), false)
  from public.golf_rounds r
  left join public.golf_ranked_round_caps c on c.round_id = r.id
  where p_scope = 'group' and r.id = p_round_id
  union all
  select coalesce(c.cap_satang, 8000), true
  from public.casual_rounds r
  left join public.casual_ranked_round_caps c on c.round_id = r.id
  where p_scope = 'casual' and r.id = p_round_id and r.user_id = (select auth.uid());
$$;

create function public.set_ranked_round_cap(p_round_id uuid, p_scope text, p_cap_satang integer)
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_saved integer;
begin
  if p_cap_satang is null or p_cap_satang not between 0 and 99999999 then
    raise exception 'Invalid cap' using errcode = '22023';
  end if;
  if p_scope = 'group' then
    insert into public.golf_ranked_round_caps(round_id, cap_satang)
    values(p_round_id, p_cap_satang)
    on conflict(round_id) do update set cap_satang = excluded.cap_satang
    returning cap_satang into strict v_saved;
  elsif p_scope = 'casual' then
    insert into public.casual_ranked_round_caps(round_id, cap_satang)
    values(p_round_id, p_cap_satang)
    on conflict(round_id) do update set cap_satang = excluded.cap_satang
    returning cap_satang into strict v_saved;
  else
    raise exception 'Invalid round scope' using errcode = '22023';
  end if;
  return v_saved;
end
$$;

revoke all on function public.get_ranked_round_cap(uuid, text), public.set_ranked_round_cap(uuid, text, integer)
  from public, anon, authenticated;
grant execute on function public.get_ranked_round_cap(uuid, text), public.set_ranked_round_cap(uuid, text, integer)
  to authenticated;
