-- Group-scoped roster for Game & Lucky Draw. Share only the same name and
-- current aggregate HCP already visible to members in Ranking.
create function public.get_golf_team_roster(p_group_id uuid)
returns table (user_id uuid, player_name text, handicap numeric)
language sql stable security invoker set search_path = '' as $$
  select h.user_id,coalesce(public.golfgag_shared_name(n.nickname,n.full_name),'สมาชิกก๊วน'),h.handicap
  from golfgag_exp_internal.get_group_handicaps(p_group_id) h
  left join public.get_group_player_names(p_group_id) n on n.user_id=h.user_id
  order by 2,1;
$$;
revoke all on function public.get_golf_team_roster(uuid) from public,anon,authenticated;
grant execute on function public.get_golf_team_roster(uuid) to authenticated;
