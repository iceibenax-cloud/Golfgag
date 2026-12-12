-- Custom competitions deliberately leave scoring to the committee. The app stores
-- the rules and publishes an explicit, versioned ranking of organizer-entered results.
create table golfgag_tournament_internal.custom_result_settings (
  tournament_id uuid primary key references public.golf_tournaments(id) on delete cascade,
  rule_text text not null check (char_length(rule_text) between 1 and 600),
  high_wins boolean not null,
  version integer not null default 1,
  published_at timestamptz
);
create table golfgag_tournament_internal.custom_result_entries (
  tournament_id uuid not null references golfgag_tournament_internal.custom_result_settings(tournament_id) on delete cascade,
  key uuid not null default pg_catalog.gen_random_uuid(),
  player_key uuid references public.golf_tournament_registrations(check_in_key) on delete cascade,
  team_label text check (team_label is null or char_length(team_label) between 1 and 60),
  score integer not null check (score between -100000 and 100000),
  primary key(tournament_id,key),
  unique(tournament_id,player_key),
  check ((player_key is null) <> (team_label is null))
);
create unique index tournament_custom_unique_team on golfgag_tournament_internal.custom_result_entries(tournament_id,lower(team_label)) where team_label is not null;
alter table golfgag_tournament_internal.custom_result_settings enable row level security;
alter table golfgag_tournament_internal.custom_result_entries enable row level security;
revoke all on table golfgag_tournament_internal.custom_result_settings,golfgag_tournament_internal.custom_result_entries from public,anon,authenticated;

create function golfgag_tournament_internal.get_golf_tournament_custom_results(p_event uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  who uuid := auth.uid();
  ev public.golf_tournaments%rowtype;
  cfg golfgag_tournament_internal.custom_result_settings%rowtype;
  is_owner boolean;
begin
  if who is null or coalesce(auth.jwt()->>'is_anonymous','false')='true' then return null; end if;
  select * into ev from public.golf_tournaments where id=p_event and competition_format='custom' and scoring_method='custom' and status<>'cancelled';
  if ev.id is null then return null; end if;
  is_owner := ev.created_by=who;
  if not is_owner and not exists(select 1 from public.golf_tournament_registrations r where r.tournament_id=p_event and r.user_id=who) then return null; end if;
  select * into cfg from golfgag_tournament_internal.custom_result_settings where tournament_id=p_event;
  return jsonb_build_object(
    'team',ev.competition_type='team',
    'rules',cfg.rule_text,'high_wins',coalesce(cfg.high_wins,true),
    'version',case when is_owner then coalesce(cfg.version,0) end,
    'published',cfg.published_at is not null,
    'can_enter', is_owner and ev.status in ('registration_open','registration_closed','in_progress') and ev.tournament_date<=(now() at time zone 'Asia/Bangkok')::date,
    'roster',case when is_owner and ev.competition_type='individual' then (
      select coalesce(jsonb_agg(jsonb_build_object('key',r.check_in_key,'name',coalesce(nullif(btrim(p.nickname),''),'สมาชิก Golfgag')) order by p.nickname,r.check_in_key),'[]'::jsonb)
      from public.golf_tournament_registrations r left join public.profiles p on p.id=r.user_id
      where r.tournament_id=p_event and r.checked_in_at is not null
    ) else '[]'::jsonb end,
    'rows',case when is_owner or cfg.published_at is not null then coalesce((
      select jsonb_agg(jsonb_build_object('key',case when is_owner then v.key end,'player_key',case when is_owner then v.player_key end,
        'name',v.name,'score',v.score,'place',v.place) order by v.place,v.name,v.key)
      from (
        select e.key,e.player_key,coalesce(e.team_label,nullif(btrim(p.nickname),''),'สมาชิก Golfgag') as name,e.score,
          rank() over(order by case when cfg.high_wins then -e.score else e.score end) as place
        from golfgag_tournament_internal.custom_result_entries e
        left join public.golf_tournament_registrations r on r.check_in_key=e.player_key and r.tournament_id=p_event
        left join public.profiles p on p.id=r.user_id
        where e.tournament_id=p_event
      ) v
    ),'[]'::jsonb) else '[]'::jsonb end);
end;
$$;

create function golfgag_tournament_internal.set_golf_tournament_custom_results(p_event uuid,p_expected integer,p_action text,p_rules text,p_high_wins boolean,p_key uuid,p_player uuid,p_team text,p_score integer)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  who uuid := auth.uid();
  ev public.golf_tournaments%rowtype;
  cfg golfgag_tournament_internal.custom_result_settings%rowtype;
  clean_team text := nullif(btrim(coalesce(p_team,'')),'');
  prior_player uuid;
  can_enter boolean;
begin
  if who is null or coalesce(auth.jwt()->>'is_anonymous','false')='true' then raise exception 'NOT_AUTHORIZED' using errcode='42501'; end if;
  select * into ev from public.golf_tournaments where id=p_event and created_by=who and competition_format='custom' and scoring_method='custom' and status<>'cancelled' for update;
  if ev.id is null then raise exception 'NOT_AUTHORIZED' using errcode='42501'; end if;
  select * into cfg from golfgag_tournament_internal.custom_result_settings where tournament_id=p_event;
  if p_expected is distinct from coalesce(cfg.version,0) then raise exception 'STALE_CUSTOM_RESULTS'; end if;
  can_enter := ev.status in ('registration_open','registration_closed','in_progress') and ev.tournament_date<=(now() at time zone 'Asia/Bangkok')::date;
  if cfg.published_at is not null and p_action is distinct from 'hide' then raise exception 'CUSTOM_RESULTS_PUBLISHED'; end if;
  if p_action = 'rules' then
    if ev.status not in ('draft','registration_open','registration_closed','in_progress') or p_high_wins is null or char_length(btrim(coalesce(p_rules,''))) not between 1 and 600 then raise exception 'INVALID_CUSTOM_RULES'; end if;
    insert into golfgag_tournament_internal.custom_result_settings(tournament_id,rule_text,high_wins)
      values(p_event,btrim(p_rules),p_high_wins)
      on conflict(tournament_id) do update set rule_text=excluded.rule_text,high_wins=excluded.high_wins,
        version=golfgag_tournament_internal.custom_result_settings.version+1;
  elsif p_action in ('score','delete','publish','hide') then
    if cfg.tournament_id is null then raise exception 'INVALID_CUSTOM_RULES'; end if;
    if p_action='hide' then
      if cfg.published_at is null or ev.status<>'completed' then raise exception 'INVALID_CUSTOM_STATE'; end if;
      update golfgag_tournament_internal.custom_result_settings set published_at=null where tournament_id=p_event;
      update public.golf_tournaments set status='registration_closed',updated_at=pg_catalog.clock_timestamp() where id=p_event;
    elsif not can_enter then raise exception 'INVALID_CUSTOM_STATE';
    elsif p_action='publish' then
      if not exists(select 1 from golfgag_tournament_internal.custom_result_entries where tournament_id=p_event) then raise exception 'CUSTOM_RESULT_REQUIRED'; end if;
      if ev.competition_type='individual' and exists (
        select 1 from golfgag_tournament_internal.custom_result_entries e
        left join public.golf_tournament_registrations r on r.tournament_id=p_event and r.check_in_key=e.player_key
        where e.tournament_id=p_event and r.checked_in_at is null
      ) then raise exception 'CUSTOM_PLAYER_NOT_CHECKED_IN'; end if;
      update golfgag_tournament_internal.custom_result_settings set published_at=pg_catalog.clock_timestamp() where tournament_id=p_event;
      update public.golf_tournaments set status='completed',updated_at=pg_catalog.clock_timestamp() where id=p_event;
    elsif p_action='delete' then
      delete from golfgag_tournament_internal.custom_result_entries where tournament_id=p_event and key=p_key;
      if not found then raise exception 'INVALID_CUSTOM_ENTRY'; end if;
    else
      if p_score is null or p_score not between -100000 and 100000 then raise exception 'INVALID_CUSTOM_ENTRY'; end if;
      if ev.competition_type='team' then
        if p_player is not null or clean_team is null or char_length(clean_team)>60 or clean_team ~ '[[:cntrl:]]' then raise exception 'INVALID_CUSTOM_ENTRY'; end if;
      elsif clean_team is not null or not exists(select 1 from public.golf_tournament_registrations r where r.tournament_id=p_event and r.check_in_key=p_player and r.checked_in_at is not null) then
        raise exception 'INVALID_CUSTOM_ENTRY';
      end if;
      if p_key is null then
        insert into golfgag_tournament_internal.custom_result_entries(tournament_id,player_key,team_label,score) values(p_event,p_player,clean_team,p_score);
      else
        select player_key into prior_player from golfgag_tournament_internal.custom_result_entries where tournament_id=p_event and key=p_key;
        if not found or prior_player is distinct from p_player then raise exception 'INVALID_CUSTOM_ENTRY'; end if;
        update golfgag_tournament_internal.custom_result_entries set team_label=clean_team,score=p_score where tournament_id=p_event and key=p_key;
      end if;
    end if;
    update golfgag_tournament_internal.custom_result_settings set version=version+1 where tournament_id=p_event;
  else raise exception 'INVALID_CUSTOM_ACTION';
  end if;
  return golfgag_tournament_internal.get_golf_tournament_custom_results(p_event);
exception
  when unique_violation then raise exception 'DUPLICATE_CUSTOM_ENTRY';
end;
$$;

create function public.get_golf_tournament_custom_results(p_event uuid)
returns jsonb language sql stable security invoker set search_path='' as $$
  select golfgag_tournament_internal.get_golf_tournament_custom_results(p_event)
$$;
create function public.set_golf_tournament_custom_results(p_event uuid,p_expected integer,p_action text,p_rules text,p_high_wins boolean,p_key uuid,p_player uuid,p_team text,p_score integer)
returns jsonb language sql security invoker set search_path='' as $$
  select golfgag_tournament_internal.set_golf_tournament_custom_results(p_event,p_expected,p_action,p_rules,p_high_wins,p_key,p_player,p_team,p_score)
$$;
revoke all on function golfgag_tournament_internal.get_golf_tournament_custom_results(uuid),public.get_golf_tournament_custom_results(uuid),
 golfgag_tournament_internal.set_golf_tournament_custom_results(uuid,integer,text,text,boolean,uuid,uuid,text,integer),public.set_golf_tournament_custom_results(uuid,integer,text,text,boolean,uuid,uuid,text,integer) from public,anon,authenticated;
grant execute on function golfgag_tournament_internal.get_golf_tournament_custom_results(uuid),public.get_golf_tournament_custom_results(uuid),
 golfgag_tournament_internal.set_golf_tournament_custom_results(uuid,integer,text,text,boolean,uuid,uuid,text,integer),public.set_golf_tournament_custom_results(uuid,integer,text,text,boolean,uuid,uuid,text,integer) to authenticated;
