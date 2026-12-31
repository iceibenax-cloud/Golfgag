-- Guests are round-only players; never create an auth/profile/group membership.
-- Existing member rows remain unchanged. A separate guest_name avoids exposing
-- historical member_name snapshots that may contain a surname.
alter table public.golf_round_players
  alter column user_id drop not null,
  add column guest_name text,
  add constraint golf_round_players_member_or_guest_check check (
    (user_id is not null and guest_name is null) or
    (user_id is null and guest_name is not null
      and guest_name=btrim(guest_name)
      and char_length(guest_name) between 1 and 40
      and guest_name !~ '[[:cntrl:]]')
  );

create unique index golf_round_players_guest_name_unique
  on public.golf_round_players(round_id, lower(guest_name))
  where user_id is null;

-- Compatibility: older roster clients must never delete guest players when
-- they save their member selection.
CREATE OR REPLACE FUNCTION public.manage_round_players(p_round_id uuid, p_user_ids uuid[], p_confirm_delete boolean DEFAULT false)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
    v_group_id uuid;
    v_creator_id uuid;
    v_owner_id uuid;
    v_round_type text;
BEGIN

    -- 1. Check round and lock
    SELECT r.group_id, r.created_by, g.owner_id, r.round_type
    INTO v_group_id, v_creator_id, v_owner_id, v_round_type
    FROM public.golf_rounds r
    JOIN public.golf_groups g ON g.id = r.group_id
    WHERE r.id = p_round_id
    FOR UPDATE OF r;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Round not found';
    END IF;

    -- 2. Check permission
    IF auth.uid() IS NULL OR NOT (
        auth.uid() IS NOT DISTINCT FROM v_owner_id
        OR auth.uid() IS NOT DISTINCT FROM v_creator_id
    ) THEN
        RAISE EXCEPTION 'Permission denied';
    END IF;

    -- 3. Group round only
    IF v_round_type IS DISTINCT FROM 'group' THEN
        RAISE EXCEPTION 'Only group rounds are supported';
    END IF;

    -- 4. Minimum 1 player
    IF COALESCE(cardinality(p_user_ids), 0) = 0 THEN
        RAISE EXCEPTION 'At least one player is required';
    END IF;

    -- 5. Validate group members
    IF EXISTS (
        SELECT 1
        FROM unnest(p_user_ids) AS u(user_id)
        WHERE NOT EXISTS (
            SELECT 1
            FROM public.golf_group_members gm
            WHERE gm.group_id = v_group_id
              AND gm.user_id = u.user_id
        )
    ) THEN
        RAISE EXCEPTION 'Invalid group member';
    END IF;

    -- 6. Lock existing players
    PERFORM 1
    FROM public.golf_round_players
    WHERE round_id = p_round_id
    FOR UPDATE;

    -- 7. Check confirmation before removing players
    IF EXISTS (
        SELECT 1
        FROM public.golf_round_players p
        WHERE p.round_id = p_round_id
          AND (
              p.user_id IS NOT NULL
              AND NOT (p.user_id = ANY(p_user_ids))
          )
    ) AND p_confirm_delete IS DISTINCT FROM true THEN
        RAISE EXCEPTION 'DELETE_CONFIRMATION_REQUIRED';
    END IF;

    -- 8. Add selected players
    INSERT INTO public.golf_round_players (
        round_id,
        user_id,
        member_name
    )
    SELECT
        p_round_id,
        gm.user_id,
        coalesce(public.golfgag_shared_name(p.nickname,p.first_name),'ไม่ระบุชื่อ')
    FROM public.golf_group_members gm
    left join public.profiles p on p.id=gm.user_id
    WHERE gm.group_id = v_group_id
      AND gm.user_id = ANY(p_user_ids)
    ON CONFLICT (round_id, user_id) DO NOTHING;

    -- 9. Remove unselected players
    DELETE FROM public.golf_round_players
    WHERE round_id = p_round_id
      AND (
          user_id IS NOT NULL
          AND NOT (user_id = ANY(p_user_ids))
      );

END;
$function$;


-- New atomic roster operation. Only the owner or creator of an open group
-- round who remains a group member may edit the roster.
create or replace function golfgag_internal.manage_group_round_roster(
  p_round_id uuid,
  p_user_ids uuid[],
  p_new_guest_names text[],
  p_remove_guest_ids uuid[],
  p_confirm_delete boolean default false
) returns void
language plpgsql security definer set search_path to ''
as $$
declare
  r record;
  v_user uuid := auth.uid();
  v_names text[] := coalesce(p_new_guest_names, array[]::text[]);
  v_remove uuid[] := coalesce(p_remove_guest_ids, array[]::uuid[]);
begin
  select gr.id, gr.group_id, gr.round_type, gr.closed_at, gr.created_by, g.owner_id
    into r from public.golf_rounds gr join public.golf_groups g on g.id=gr.group_id
    where gr.id=p_round_id for update of gr;
  if not found or v_user is null
      or coalesce(auth.jwt()->>'is_anonymous','false')='true'
      or (v_user is distinct from r.owner_id and v_user is distinct from r.created_by)
      or not exists(select 1 from public.golf_group_members m where m.group_id=r.group_id and m.user_id=v_user)
    then raise exception 'ROUND_ROSTER_FORBIDDEN' using errcode='42501'; end if;
  if r.round_type is distinct from 'group'
    then raise exception 'GROUP_ROUND_ONLY' using errcode='22023'; end if;
  if r.closed_at is not null
    then raise exception 'ROUND_CLOSED' using errcode='55000'; end if;

  if cardinality(v_names)>20 or cardinality(v_remove)>20
    or exists(select 1 from unnest(v_names) as n(name)
      where name is null or char_length(btrim(name)) not between 1 and 40 or name ~ '[[:cntrl:]]')
    then raise exception 'INVALID_GUEST_NAME' using errcode='22023'; end if;
  if exists(select 1 from unnest(v_remove) as ids(id)
    where not exists(select 1 from public.golf_round_players p
      where p.round_id=p_round_id and p.user_id is null and p.id=ids.id))
    then raise exception 'INVALID_GUEST_PLAYER' using errcode='22023'; end if;
  if cardinality(v_remove)>0 and p_confirm_delete is distinct from true
    then raise exception 'DELETE_CONFIRMATION_REQUIRED' using errcode='22023'; end if;

  -- Member selection must remain intact; guest removal is explicit.
  perform public.manage_round_players(p_round_id,p_user_ids,p_confirm_delete);
  delete from public.golf_round_players p
    where p.round_id=p_round_id and p.user_id is null and p.id=any(v_remove);

  if (select count(*) from public.golf_round_players p where p.round_id=p_round_id and p.user_id is null)
       + cardinality(v_names)>20 then
    raise exception 'GUEST_LIMIT_EXCEEDED' using errcode='22023'; end if;

  -- Unique index rejects duplicate names (including names differing only in case).
  insert into public.golf_round_players(round_id,user_id,member_name,guest_name)
    select p_round_id,null,btrim(n.name),btrim(n.name) from unnest(v_names) as n(name);
end;
$$;
revoke all on function golfgag_internal.manage_group_round_roster(uuid,uuid[],text[],uuid[],boolean) from public, anon, authenticated;
grant execute on function golfgag_internal.manage_group_round_roster(uuid,uuid[],text[],uuid[],boolean) to authenticated;

create or replace function public.manage_group_round_roster(
  p_round_id uuid,
  p_user_ids uuid[],
  p_new_guest_names text[],
  p_remove_guest_ids uuid[],
  p_confirm_delete boolean default false
) returns void language sql security invoker set search_path to ''
as $$
  select golfgag_internal.manage_group_round_roster(p_round_id,p_user_ids,p_new_guest_names,p_remove_guest_ids,p_confirm_delete);
$$;
revoke all on function public.manage_group_round_roster(uuid,uuid[],text[],uuid[],boolean) from public, anon, authenticated;
grant execute on function public.manage_group_round_roster(uuid,uuid[],text[],uuid[],boolean) to authenticated;
