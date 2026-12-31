-- Personal rounds keep all historic scores and retain the existing owner-only
-- statistics/EXP semantics. No historical round is closed automatically.
alter table public.casual_rounds add column closed_at timestamptz;
create index casual_rounds_open_user_play_idx
  on public.casual_rounds(user_id,play_date desc,created_at desc,id desc) where closed_at is null;
create index casual_rounds_closed_user_play_idx
  on public.casual_rounds(user_id,play_date desc,created_at desc,id desc) where closed_at is not null;

-- Only the creator's one self card can feed their account statistics/EXP.
create unique index casual_round_players_one_self
  on public.casual_round_players(round_id) where is_me;
-- Prevent a misassociated score from circumventing an archived round's lock.
alter table public.casual_round_players add constraint casual_round_players_id_round_unique unique(id,round_id);
alter table public.casual_round_scores add constraint casual_round_scores_player_round_fkey
  foreign key(player_id,round_id) references public.casual_round_players(id,round_id) on delete cascade;

create function golfgag_internal.guard_closed_casual_round()
returns trigger language plpgsql security invoker set search_path=''
as $$
begin
  if tg_op='INSERT' then
    if new.closed_at is not null then raise exception 'Use the close round action' using errcode='42501'; end if;
    return new;
  end if;
  if old.closed_at is not null then raise exception 'ROUND_CLOSED' using errcode='55000'; end if;
  if tg_op='DELETE' then return old; end if;
  if current_user in ('authenticated','anon') and new.closed_at is distinct from old.closed_at then
    raise exception 'Use the close round action' using errcode='42501';
  end if;
  return new;
end
$$;
revoke all on function golfgag_internal.guard_closed_casual_round() from public,anon,authenticated;
create trigger guard_closed_casual_round before insert or update or delete on public.casual_rounds
  for each row execute function golfgag_internal.guard_closed_casual_round();

-- Serialize child writes (including old clients and game setting writes) with
-- round closure. Open-round cascade deletion is still possible.
create function golfgag_internal.guard_closed_casual_child()
returns trigger language plpgsql security definer set search_path=''
as $$
declare v_before uuid; v_after uuid; v_parent record;
begin
  if tg_op<>'INSERT' then v_before:=old.round_id; end if;
  if tg_op<>'DELETE' then v_after:=new.round_id; end if;
  for v_parent in select r.closed_at from public.casual_rounds r
    where r.id in (v_before,v_after) order by r.id for share
  loop
    if v_parent.closed_at is not null then raise exception 'ROUND_CLOSED' using errcode='55000'; end if;
  end loop;
  if tg_op='DELETE' then return old; end if;
  return new;
end
$$;
revoke all on function golfgag_internal.guard_closed_casual_child() from public,anon,authenticated;
create trigger guard_closed_casual_players before insert or update or delete on public.casual_round_players
  for each row execute function golfgag_internal.guard_closed_casual_child();
create trigger guard_closed_casual_scores before insert or update or delete on public.casual_round_scores
  for each row execute function golfgag_internal.guard_closed_casual_child();
create trigger guard_closed_casual_rules before insert or update or delete on public.casual_ranked_round_caps
  for each row execute function golfgag_internal.guard_closed_casual_child();

-- Preview is non-mutating. Explicit confirmation uses the exact missing-hole
-- count shown by the preview and locks the parent until the change commits.
create function golfgag_internal.finish_casual_round(
  p_round_id uuid, p_expected_missing integer default null, p_expected_member_missing integer default null
) returns table(closed_at timestamptz,missing_holes integer,member_missing_holes integer)
language plpgsql security definer set search_path=''
as $$
declare r public.casual_rounds%rowtype; n_missing integer; n_member integer;
begin
  if auth.uid() is null or coalesce(auth.jwt()->>'is_anonymous','false')='true'
    then raise exception 'ROUND_FORBIDDEN' using errcode='42501'; end if;
  select * into r from public.casual_rounds c where c.id=p_round_id and c.user_id=auth.uid() for update;
  if not found then raise exception 'ROUND_FORBIDDEN' using errcode='42501'; end if;
  select count(*)::integer into n_missing from generate_series(1,r.hole_count) h(hole)
    where not exists(select 1 from public.casual_round_players p where p.round_id=r.id)
      or exists(select 1 from public.casual_round_players p where p.round_id=r.id and not exists(
        select 1 from public.casual_round_scores s where s.round_id=r.id and s.player_id=p.id and s.hole_number=h.hole and s.strokes>0));
  select count(*)::integer into n_member from generate_series(1,r.hole_count) h(hole)
    where not exists(select 1 from public.casual_round_players p join public.casual_round_scores s
      on s.player_id=p.id and s.round_id=p.round_id where p.round_id=r.id and p.is_me and s.hole_number=h.hole and s.strokes>0);
  if r.closed_at is not null or p_expected_missing is null then
    return query select r.closed_at,n_missing,n_member; return;
  end if;
  if p_expected_missing is distinct from n_missing or p_expected_member_missing is distinct from n_member then raise exception 'ROUND_PROGRESS_CHANGED' using errcode='40001'; end if;
  update public.casual_rounds c set closed_at=now() where c.id=r.id returning c.closed_at into r.closed_at;
  return query select r.closed_at,n_missing,n_member;
end
$$;
revoke all on function golfgag_internal.finish_casual_round(uuid,integer,integer) from public,anon,authenticated;
grant execute on function golfgag_internal.finish_casual_round(uuid,integer,integer) to authenticated;
create function public.finish_casual_round(p_round_id uuid,p_expected_missing integer default null,p_expected_member_missing integer default null)
returns table(closed_at timestamptz,missing_holes integer,member_missing_holes integer)
language sql security invoker set search_path='' as $$
  select * from golfgag_internal.finish_casual_round(p_round_id,p_expected_missing,p_expected_member_missing);
$$;
revoke all on function public.finish_casual_round(uuid,integer,integer) from public,anon,authenticated;
grant execute on function public.finish_casual_round(uuid,integer,integer) to authenticated;

create function public.list_casual_round_history(p_query text default '',p_offset integer default 0)
returns table(id uuid,round_name text,course_name text,play_date date,hole_count integer,created_at timestamptz,closed_at timestamptz)
language sql stable security invoker set search_path='' as $$
 select r.id,r.round_name,r.course_name,r.play_date,r.hole_count,r.created_at,r.closed_at
 from public.casual_rounds r where r.user_id=auth.uid() and coalesce(auth.jwt()->>'is_anonymous','false')='false' and r.closed_at is not null
 and (trim(coalesce(p_query,''))='' or strpos(lower(r.round_name),lower(left(trim(p_query),100)))>0
   or strpos(lower(r.course_name),lower(left(trim(p_query),100)))>0)
 order by r.play_date desc,r.created_at desc,r.id desc
 limit 13 offset greatest(coalesce(p_offset,0),0);
$$;
revoke all on function public.list_casual_round_history(text,integer) from public,anon,authenticated;
grant execute on function public.list_casual_round_history(text,integer) to authenticated;
