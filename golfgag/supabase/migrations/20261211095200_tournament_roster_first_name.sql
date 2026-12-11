-- Change only the owner roster label; keep the RPC signature and grants intact.
create or replace function golfgag_tournament_internal.list_golf_tournament_registrants(
  p_tournament_id uuid,
  p_offset integer default 0
)
returns table (display_name text, registered_at timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
begin
  if v_user is null or coalesce(auth.jwt()->>'is_anonymous', 'false') = 'true' or not exists (
    select 1 from public.golf_tournaments t
    where t.id = p_tournament_id and t.created_by = v_user
  ) then
    raise exception 'NOT_AUTHORIZED' using errcode = '42501';
  end if;

  return query
    select case
        when names.first_name is not null and names.nickname is not null
          and names.first_name <> names.nickname
          then names.first_name || ' (' || names.nickname || ')'
        else coalesce(names.first_name, names.nickname, 'สมาชิก Golfgag')
      end,
      r.registered_at
    from public.golf_tournament_registrations r
    left join public.profiles p on p.id = r.user_id
    cross join lateral (
      select nullif(btrim(p.first_name), '') as first_name,
        nullif(btrim(p.nickname), '') as nickname
    ) names
    where r.tournament_id = p_tournament_id
    order by r.registered_at, r.user_id
    offset greatest(coalesce(p_offset, 0), 0) limit 30;
end;
$$;
