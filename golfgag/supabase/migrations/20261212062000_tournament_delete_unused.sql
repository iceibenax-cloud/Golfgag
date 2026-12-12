-- Keep the existing PIN-protected API. Unused, unstarted listings may be
-- removed by their creator even after signup is opened.
create or replace function public.delete_golf_tournament(p_tournament_id uuid,p_pin text)
returns void language plpgsql security definer set search_path='' as $$
declare
  v_user_id uuid:=auth.uid();
  v_pin_hash text;
  v_status text;
begin
  if v_user_id is null or coalesce(auth.jwt()->>'is_anonymous','false')='true' then
    raise exception 'กรุณาเข้าสู่ระบบก่อน' using errcode='42501';
  end if;

  -- Registration, check-in, round start and other setup writers use this row too.
  select status into v_status from public.golf_tournaments
  where id=p_tournament_id and created_by=v_user_id for update;
  if not found then raise exception 'คุณไม่มีสิทธิ์ลบการแข่งขันนี้' using errcode='42501'; end if;

  if not coalesce(v_status in ('draft','registration_open','registration_closed'),false) then
    raise exception 'ลบไม่ได้ เพราะการแข่งขันเริ่มแล้วหรือปิดรายการไปแล้ว';
  end if;

  if exists(select 1 from public.golf_tournament_registrations where tournament_id=p_tournament_id) then
    raise exception 'ลบไม่ได้ เพราะมีผู้สมัครอยู่ในรายการนี้';
  end if;
  if exists(select 1 from golfgag_tournament_internal.pairings_publications where tournament_id=p_tournament_id)
     or exists(select 1 from golfgag_tournament_internal.stroke_rounds where tournament_id=p_tournament_id)
     or exists(select 1 from golfgag_tournament_internal.team_rounds where tournament_id=p_tournament_id)
     or exists(select 1 from golfgag_tournament_internal.team_cards where tournament_id=p_tournament_id)
     or exists(select 1 from golfgag_tournament_internal.matches where tournament_id=p_tournament_id)
     or exists(select 1 from golfgag_tournament_internal.custom_result_entries where tournament_id=p_tournament_id) then
    raise exception 'ลบไม่ได้ เพราะรายการนี้มีการจัดก๊วน ทีม หรือบันทึกผลแล้ว';
  end if;

  if p_pin is null or p_pin !~ '^[0-9]{4}$' then raise exception 'กรุณากรอก PIN 4 หลัก'; end if;
  select pin_hash into v_pin_hash from public.profiles where id=v_user_id;
  if v_pin_hash is null then raise exception 'กรุณาตั้ง PIN ในหน้า Profile ก่อนลบการแข่งขัน'; end if;
  if extensions.crypt(p_pin,v_pin_hash) is distinct from v_pin_hash then raise exception 'PIN ไม่ถูกต้อง'; end if;

  delete from public.golf_tournaments where id=p_tournament_id and created_by=v_user_id and status=v_status;
  if not found then raise exception 'ไม่สามารถลบการแข่งขันได้'; end if;
end;
$$;
revoke all on function public.delete_golf_tournament(uuid,text) from public,anon;
grant execute on function public.delete_golf_tournament(uuid,text) to authenticated;
