-- Phase 6: knockout stage (semi-finals, third-place match, final).
-- ADDITIVE and safe to run more than once. Run after phase5.sql.
-- Group matches and group results are never touched. save_match_result is
-- left exactly as it is; knockout matches are saved with save_knockout_result.

-- ---------- 1. New optional columns ----------

alter table matches
  add column if not exists home_penalties int,
  add column if not exists away_penalties int,
  add column if not exists bracket_slot int;

alter table tournaments
  add column if not exists knockout_format text,
  add column if not exists knockout_third_place boolean not null default false;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'matches_penalties_check') then
    alter table matches
      add constraint matches_penalties_check
      check (
        (home_penalties is null and away_penalties is null)
        or (home_penalties is not null and away_penalties is not null
            and home_penalties >= 0 and away_penalties >= 0
            and home_penalties <> away_penalties)
      );
  end if;

  if not exists (select 1 from pg_constraint where conname = 'tournaments_knockout_format_check') then
    alter table tournaments
      add constraint tournaments_knockout_format_check
      check (knockout_format is null
             or knockout_format in ('FINAL_ONLY', 'SEMIS_AND_FINAL'));
  end if;
end $$;

-- ---------- 2. Helpers ----------

-- Winner of a finished match: higher score, otherwise higher shootout score.
create or replace function public.gs_match_winner(m matches)
returns uuid
language sql immutable
as $$
  select case
    when m.home_score > m.away_score then m.home_team_id
    when m.home_score < m.away_score then m.away_team_id
    when m.home_penalties > m.away_penalties then m.home_team_id
    when m.home_penalties < m.away_penalties then m.away_team_id
    else null
  end;
$$;

create or replace function public.gs_match_loser(m matches)
returns uuid
language sql immutable
as $$
  select case
    when public.gs_match_winner(m) is null then null
    when public.gs_match_winner(m) = m.home_team_id then m.away_team_id
    else m.home_team_id
  end;
$$;

-- Inserts one knockout match. The jsonb_populate_record trick keeps this
-- working whether stage/status are text or enums (same approach as phase1).
create or replace function public.gs_new_knockout_match(
  p_tournament_id uuid,
  p_home uuid,
  p_away uuid,
  p_stage text,
  p_round int,
  p_slot int,
  p_location text
) returns uuid
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_id uuid;
begin
  insert into matches (
    tournament_id, home_team_id, away_team_id,
    home_score, away_score, status, stage, round_number,
    bracket_slot, location
  ) values (
    p_tournament_id, p_home, p_away,
    0, 0,
    (jsonb_populate_record(null::matches,
       jsonb_build_object('status', 'SCHEDULED'))).status,
    (jsonb_populate_record(null::matches,
       jsonb_build_object('stage', p_stage))).stage,
    p_round, p_slot, p_location
  )
  returning id into v_id;

  return v_id;
end;
$$;

-- Creates (or refreshes) the final and third-place match once BOTH
-- semi-finals are finished. Does nothing before that.
create or replace function public.gs_advance_knockout(p_tournament_id uuid)
returns void
language plpgsql
security invoker
set search_path = public
as $$
declare
  t tournaments;
  sf1 matches;
  sf2 matches;
  fin matches;
  thr matches;
  w1 uuid; w2 uuid; l1 uuid; l2 uuid;
begin
  select * into t from tournaments where id = p_tournament_id;

  if not found or t.knockout_format is distinct from 'SEMIS_AND_FINAL' then
    return;
  end if;

  select * into sf1 from matches
   where tournament_id = p_tournament_id
     and stage::text = 'SEMI_FINAL' and bracket_slot = 1;
  select * into sf2 from matches
   where tournament_id = p_tournament_id
     and stage::text = 'SEMI_FINAL' and bracket_slot = 2;

  if sf1.id is null or sf2.id is null
     or sf1.status::text <> 'FINISHED' or sf2.status::text <> 'FINISHED' then
    return;
  end if;

  w1 := public.gs_match_winner(sf1);
  w2 := public.gs_match_winner(sf2);
  l1 := public.gs_match_loser(sf1);
  l2 := public.gs_match_loser(sf2);

  if w1 is null or w2 is null then
    raise exception 'A finished semi-final needs a winner (enter the shootout if it was level).';
  end if;

  select * into fin from matches
   where tournament_id = p_tournament_id and stage::text = 'FINAL';

  if fin.id is null then
    perform public.gs_new_knockout_match(
      p_tournament_id, w1, w2, 'FINAL',
      greatest(sf1.round_number, sf2.round_number) + 1, 1, t.venue);
  elsif fin.home_team_id is distinct from w1 or fin.away_team_id is distinct from w2 then
    delete from goals where match_id = fin.id;
    delete from lineups where match_id = fin.id;
    update matches
       set home_team_id = w1, away_team_id = w2, mvp_player_id = null
     where id = fin.id;
  end if;

  if t.knockout_third_place then
    select * into thr from matches
     where tournament_id = p_tournament_id and stage::text = 'THIRD_PLACE';

    if thr.id is null then
      perform public.gs_new_knockout_match(
        p_tournament_id, l1, l2, 'THIRD_PLACE',
        greatest(sf1.round_number, sf2.round_number) + 1, 1, t.venue);
    elsif thr.home_team_id is distinct from l1 or thr.away_team_id is distinct from l2 then
      delete from goals where match_id = thr.id;
      delete from lineups where match_id = thr.id;
      update matches
         set home_team_id = l1, away_team_id = l2, mvp_player_id = null
       where id = thr.id;
    end if;
  end if;
end;
$$;

-- ---------- 3. Generate the knockout stage ----------
-- p_seeds: ordered JSON array of team ids, best seed first.
--   FINAL_ONLY      needs 2 seeds:  1 v 2
--   SEMIS_AND_FINAL needs 4 seeds:  1 v 4 and 2 v 3

create or replace function public.generate_knockout(
  p_tournament_id uuid,
  p_format text,
  p_third_place boolean,
  p_seeds jsonb
) returns int
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  t tournaments;
  v_need int;
  v_seeds uuid[];
  v_total int;
  v_unfinished int;
  v_round int;
begin
  if v_uid is null then
    raise exception 'You must be signed in.';
  end if;

  select * into t from tournaments
   where id = p_tournament_id and admin_id = v_uid;

  if not found then
    raise exception 'Tournament not found or you do not own it.';
  end if;

  if p_format is null or p_format not in ('FINAL_ONLY', 'SEMIS_AND_FINAL') then
    raise exception 'Choose either "final only" or "semi-finals and final".';
  end if;

  if exists (
    select 1 from matches
     where tournament_id = p_tournament_id and stage::text <> 'GROUP'
  ) then
    raise exception 'The knockout stage has already been generated.';
  end if;

  select count(*),
         count(*) filter (where status::text <> 'FINISHED'),
         coalesce(max(round_number), 0)
    into v_total, v_unfinished, v_round
  from matches
  where tournament_id = p_tournament_id and stage::text = 'GROUP';

  if v_total = 0 then
    raise exception 'This tournament has no group matches.';
  end if;

  if v_unfinished > 0 then
    raise exception 'Finish every group match first (% left).', v_unfinished;
  end if;

  v_need := case when p_format = 'FINAL_ONLY' then 2 else 4 end;

  if jsonb_typeof(p_seeds) is distinct from 'array'
     or jsonb_array_length(p_seeds) <> v_need then
    raise exception 'Pick exactly % teams for this format.', v_need;
  end if;

  begin
    select array_agg(e.x::uuid order by e.ord) into v_seeds
    from jsonb_array_elements_text(p_seeds) with ordinality as e(x, ord);
  exception when others then
    raise exception 'Invalid team list.';
  end;

  if (select count(distinct s) from unnest(v_seeds) as s) <> v_need then
    raise exception 'A team appears twice in the seeding.';
  end if;

  if (select count(*) from teams
       where tournament_id = p_tournament_id and id = any(v_seeds)) <> v_need then
    raise exception 'Every seeded team must belong to this tournament.';
  end if;

  if p_format = 'FINAL_ONLY' then
    perform public.gs_new_knockout_match(
      p_tournament_id, v_seeds[1], v_seeds[2], 'FINAL', v_round + 1, 1, t.venue);

    update tournaments
       set knockout_format = 'FINAL_ONLY', knockout_third_place = false
     where id = p_tournament_id;

    return 1;
  end if;

  perform public.gs_new_knockout_match(
    p_tournament_id, v_seeds[1], v_seeds[4], 'SEMI_FINAL', v_round + 1, 1, t.venue);
  perform public.gs_new_knockout_match(
    p_tournament_id, v_seeds[2], v_seeds[3], 'SEMI_FINAL', v_round + 1, 2, t.venue);

  update tournaments
     set knockout_format = 'SEMIS_AND_FINAL',
         knockout_third_place = coalesce(p_third_place, false)
   where id = p_tournament_id;

  return 2;
end;
$$;

-- ---------- 4. Save a knockout result ----------

create or replace function public.save_knockout_result(
  p_match_id uuid,
  p_home int,
  p_away int,
  p_status text,
  p_location text,
  p_referee text,
  p_scheduled timestamptz,
  p_mvp uuid,
  p_goals jsonb,
  p_home_pens int default null,
  p_away_pens int default null
) returns void
language plpgsql
security invoker
set search_path = public
as $$
declare
  m matches;
  v_hp int := p_home_pens;
  v_ap int := p_away_pens;
begin
  select * into m from matches where id = p_match_id;

  if not found then
    raise exception 'Match not found or you do not have access to it.';
  end if;

  if m.stage::text = 'GROUP' then
    raise exception 'Group matches are saved with save_match_result.';
  end if;

  if m.stage::text = 'SEMI_FINAL' then
    -- Rule 7: no changes once the match this result feeds into has started.
    if exists (
      select 1 from matches
       where tournament_id = m.tournament_id
         and stage::text in ('FINAL', 'THIRD_PLACE')
         and status::text <> 'SCHEDULED'
    ) then
      raise exception 'The final or third-place match has already started, so this semi-final can no longer be changed.';
    end if;

    if p_status <> 'FINISHED' and exists (
      select 1 from matches
       where tournament_id = m.tournament_id
         and stage::text in ('FINAL', 'THIRD_PLACE')
    ) then
      raise exception 'This semi-final has already produced the final. Correct its score instead of reopening it.';
    end if;
  end if;

  if p_status = 'FINISHED' and p_home = p_away then
    if v_hp is null or v_ap is null then
      raise exception 'A knockout match cannot end level. Enter the penalty shootout score.';
    end if;
    if v_hp < 0 or v_ap < 0 or v_hp = v_ap then
      raise exception 'The penalty shootout needs a winner.';
    end if;
  else
    v_hp := null;
    v_ap := null;
  end if;

  perform public.save_match_result(
    p_match_id, p_home, p_away, p_status, p_location,
    p_referee, p_scheduled, p_mvp, p_goals);

  update matches
     set home_penalties = v_hp, away_penalties = v_ap
   where id = p_match_id;

  if m.stage::text = 'SEMI_FINAL' then
    perform public.gs_advance_knockout(m.tournament_id);
  end if;
end;
$$;

-- ---------- 5. Undo a bracket that has not started ----------
-- Only while every knockout match is still SCHEDULED, so no result is lost.

create or replace function public.reset_knockout(p_tournament_id uuid)
returns void
language plpgsql
security invoker
set search_path = public
as $$
begin
  if not exists (
    select 1 from tournaments
     where id = p_tournament_id and admin_id = auth.uid()
  ) then
    raise exception 'Tournament not found or you do not own it.';
  end if;

  if exists (
    select 1 from matches
     where tournament_id = p_tournament_id
       and stage::text <> 'GROUP'
       and status::text <> 'SCHEDULED'
  ) then
    raise exception 'The knockout stage has already started and cannot be reset.';
  end if;

  delete from goals
   where match_id in (
     select id from matches
      where tournament_id = p_tournament_id and stage::text <> 'GROUP');

  delete from matches
   where tournament_id = p_tournament_id and stage::text <> 'GROUP';

  update tournaments
     set knockout_format = null, knockout_third_place = false
   where id = p_tournament_id;
end;
$$;

grant execute on function public.gs_match_winner(matches) to authenticated;
grant execute on function public.gs_match_loser(matches) to authenticated;
grant execute on function public.gs_new_knockout_match(uuid, uuid, uuid, text, int, int, text) to authenticated;
grant execute on function public.gs_advance_knockout(uuid) to authenticated;
grant execute on function public.generate_knockout(uuid, text, boolean, jsonb) to authenticated;
grant execute on function public.save_knockout_result(uuid, int, int, text, text, text, timestamptz, uuid, jsonb, int, int) to authenticated;
grant execute on function public.reset_knockout(uuid) to authenticated;
