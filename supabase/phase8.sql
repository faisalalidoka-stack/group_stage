-- Phase 8: match-day scoring. ADDITIVE and safe to run more than once.
-- Run after phase7.sql.
--
--  * Goals become events (own goals, idempotent client ids). For a match
--    scored live, the score is DERIVED from its goals by a trigger, so score
--    and goal list can never disagree. Existing matches stay "MANUAL" and
--    behave exactly as before.
--  * live_* functions: start, record a goal, undo a goal, finish, reopen.
--    They work for the owner, or for a scorekeeper holding a link for that
--    one tournament.
--  * Scorekeeper links (no account, expiring, revocable, one tournament).

-- ---------- 1. Columns ----------

alter table matches
  add column if not exists scoring_mode text not null default 'MANUAL',
  add column if not exists live_started_at timestamptz;

alter table goals
  add column if not exists own_goal boolean not null default false,
  add column if not exists client_id uuid,
  add column if not exists created_at timestamptz not null default now();

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'matches_scoring_mode_check') then
    alter table matches
      add constraint matches_scoring_mode_check
      check (scoring_mode in ('MANUAL', 'EVENTS'));
  end if;

  if not exists (select 1 from pg_constraint where conname = 'goals_client_id_key') then
    alter table goals add constraint goals_client_id_key unique (client_id);
  end if;
end $$;

-- ---------- 2. Scorekeeper links ----------

create table if not exists scorekeeper_links (
  id uuid primary key default gen_random_uuid(),
  tournament_id uuid not null references tournaments(id) on delete cascade,
  label text check (label is null or char_length(label) <= 60),
  token text not null unique,
  expires_at timestamptz not null,
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists scorekeeper_links_tournament_idx
  on scorekeeper_links (tournament_id);

alter table scorekeeper_links enable row level security;

drop policy if exists "owners manage scorekeeper links" on scorekeeper_links;
create policy "owners manage scorekeeper links"
on scorekeeper_links for all to authenticated
using (
  exists (select 1 from tournaments t
          where t.id = scorekeeper_links.tournament_id and t.admin_id = auth.uid())
)
with check (
  exists (select 1 from tournaments t
          where t.id = scorekeeper_links.tournament_id and t.admin_id = auth.uid())
);

create or replace function public.create_scorekeeper_link(
  p_tournament_id uuid,
  p_label text,
  p_expires_at timestamptz
) returns scorekeeper_links
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_link scorekeeper_links;
begin
  if p_expires_at is null or p_expires_at <= now() then
    raise exception 'The expiry must be in the future.';
  end if;

  if p_expires_at > now() + interval '30 days' then
    raise exception 'A scorekeeper link can last at most 30 days.';
  end if;

  insert into scorekeeper_links (tournament_id, label, token, expires_at)
  values (
    p_tournament_id,
    nullif(left(trim(coalesce(p_label, '')), 60), ''),
    replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', ''),
    p_expires_at
  )
  returning * into v_link;

  return v_link;
end;
$$;

-- Public: what a scorekeeper link is for.
create or replace function public.get_scorekeeper_link(p_token text)
returns jsonb
language plpgsql stable security definer
set search_path = public
as $$
declare
  lk scorekeeper_links;
  t tournaments;
  v_reason text;
begin
  select * into lk from scorekeeper_links where token = p_token;

  if not found then
    return jsonb_build_object('valid', false, 'reason', 'not_found');
  end if;

  select * into t from tournaments where id = lk.tournament_id;

  v_reason := case
    when lk.revoked_at is not null then 'revoked'
    when lk.expires_at <= now() then 'expired'
    else null
  end;

  return jsonb_build_object(
    'valid', v_reason is null,
    'reason', v_reason,
    'tournament_id', case when v_reason is null then t.id end,
    'tournament_name', t.name,
    'slug', t.public_slug,
    'label', lk.label,
    'expires_at', lk.expires_at
  );
end;
$$;

-- ---------- 3. Score derived from goals ----------

create or replace function public.gs_derived_score(p_match_id uuid)
returns table (home int, away int)
language sql stable
set search_path = public
as $$
  select
    count(g.id) filter (where
      case when g.own_goal
           then (case when p.team_id = m.home_team_id then m.away_team_id else m.home_team_id end)
           else p.team_id end = m.home_team_id)::int,
    count(g.id) filter (where
      case when g.own_goal
           then (case when p.team_id = m.home_team_id then m.away_team_id else m.home_team_id end)
           else p.team_id end = m.away_team_id)::int
  from matches m
  left join goals g on g.match_id = m.id
  left join players p on p.id = g.player_id
  where m.id = p_match_id;
$$;

create or replace function public.gs_recompute_score(p_match_id uuid)
returns void
language plpgsql
set search_path = public
as $$
declare
  v_mode text;
  d record;
begin
  select scoring_mode into v_mode from matches where id = p_match_id;

  if v_mode is distinct from 'EVENTS' then
    return;
  end if;

  select * into d from public.gs_derived_score(p_match_id);

  update matches
     set home_score = d.home, away_score = d.away
   where id = p_match_id
     and (home_score is distinct from d.home or away_score is distinct from d.away);
end;
$$;

create or replace function public.gs_goals_sync_score()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if tg_op <> 'INSERT' then
    perform public.gs_recompute_score(old.match_id);
  end if;

  if tg_op <> 'DELETE' and (tg_op = 'INSERT' or new.match_id is distinct from old.match_id) then
    perform public.gs_recompute_score(new.match_id);
  elsif tg_op = 'UPDATE' then
    perform public.gs_recompute_score(new.match_id);
  end if;

  return null;
end;
$$;

drop trigger if exists gs_goals_sync_score on goals;
create trigger gs_goals_sync_score
  after insert or update or delete on goals
  for each row execute function public.gs_goals_sync_score();

-- ---------- 4. The manual editor keeps working, now with own goals ----------
-- Same as phase7 plus: goals may carry own_goal / client_id, and a match that
-- is scored live gets its score from its goals (the trigger above).

create or replace function public.save_match_result(
  p_match_id uuid,
  p_home int,
  p_away int,
  p_status text,
  p_location text,
  p_referee text,
  p_scheduled timestamptz,
  p_mvp uuid,
  p_goals jsonb
) returns void
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_home uuid;
  v_away uuid;
  v_stage text;
begin
  select home_team_id, away_team_id, stage::text
    into v_home, v_away, v_stage
  from matches
  where id = p_match_id;

  if not found then
    raise exception 'Match not found or you do not have access to it.';
  end if;

  if v_stage <> 'GROUP'
     and coalesce(current_setting('gs.allow_knockout_save', true), '') <> '1' then
    raise exception 'Knockout matches are saved with save_knockout_result.';
  end if;

  if exists (
    select 1
    from jsonb_to_recordset(coalesce(p_goals, '[]'::jsonb))
         as g(player_id uuid, minute int)
    left join players p on p.id = g.player_id
    where p.team_id is distinct from v_home
      and p.team_id is distinct from v_away
  ) then
    raise exception 'Every goal scorer must belong to one of the teams in this match.';
  end if;

  update matches set
    home_score    = p_home,
    away_score    = p_away,
    status        = (jsonb_populate_record(null::matches,
                       jsonb_build_object('status', p_status))).status,
    location      = nullif(trim(coalesce(p_location, '')), ''),
    referee_name  = nullif(trim(coalesce(p_referee, '')), ''),
    scheduled_at  = p_scheduled,
    mvp_player_id = p_mvp
  where id = p_match_id;

  if not found then
    raise exception 'You do not have permission to update this match.';
  end if;

  delete from goals where match_id = p_match_id;

  insert into goals (match_id, player_id, minute, own_goal, client_id)
  select p_match_id, g.player_id, g.minute, coalesce(g.own_goal, false), g.client_id
  from jsonb_to_recordset(coalesce(p_goals, '[]'::jsonb))
       as g(player_id uuid, minute int, own_goal boolean, client_id uuid);
end;
$$;

-- ---------- 5. Live scoring ----------
-- SECURITY DEFINER so a scorekeeper (no account) can act, which means every
-- function checks for itself that the caller is the owner or holds a valid
-- link for THIS match's tournament.

create or replace function public.gs_can_score(p_tournament_id uuid, p_token text)
returns boolean
language sql stable security definer
set search_path = public
as $$
  select exists (
           select 1 from tournaments t
            where t.id = p_tournament_id and t.admin_id = auth.uid())
      or (p_token is not null and exists (
           select 1 from scorekeeper_links l
            where l.token = p_token
              and l.tournament_id = p_tournament_id
              and l.revoked_at is null
              and l.expires_at > now()));
$$;

create or replace function public.gs_live_state(p_match_id uuid)
returns jsonb
language sql stable
set search_path = public
as $$
  select jsonb_build_object(
    'match_id', m.id,
    'status', m.status::text,
    'home_score', m.home_score,
    'away_score', m.away_score,
    'home_penalties', m.home_penalties,
    'away_penalties', m.away_penalties,
    'scoring_mode', m.scoring_mode)
  from matches m where m.id = p_match_id;
$$;

create or replace function public.live_start(
  p_match_id uuid,
  p_token text default null
) returns jsonb
language plpgsql security definer
set search_path = public
as $$
declare
  m matches;
  d record;
begin
  select * into m from matches where id = p_match_id for update;

  if not found or not public.gs_can_score(m.tournament_id, p_token) then
    raise exception 'Match not found or you are not allowed to score it.';
  end if;

  if m.scoring_mode = 'EVENTS' and m.status::text = 'LIVE' then
    return public.gs_live_state(p_match_id);
  end if;

  if m.status::text = 'FINISHED' then
    raise exception 'This match has finished. Ask the organiser to reopen it.';
  end if;

  if m.scoring_mode = 'MANUAL' then
    select * into d from public.gs_derived_score(p_match_id);

    if m.home_score <> d.home or m.away_score <> d.away then
      raise exception 'This match already has a score entered by hand (%-%) that its goals do not add up to. Fix it in Fixtures first.',
        m.home_score, m.away_score;
    end if;
  end if;

  update matches
     set scoring_mode = 'EVENTS',
         status = (jsonb_populate_record(null::matches,
                    jsonb_build_object('status', 'LIVE'))).status,
         live_started_at = coalesce(live_started_at, now())
   where id = p_match_id;

  return public.gs_live_state(p_match_id);
end;
$$;

create or replace function public.live_goal(
  p_match_id uuid,
  p_player_id uuid,
  p_minute int,
  p_own_goal boolean,
  p_client_id uuid,
  p_token text default null
) returns jsonb
language plpgsql security definer
set search_path = public
as $$
declare
  m matches;
  v_team uuid;
  v_minute int;
  v_id uuid;
  v_existing_match uuid;
  v_duplicate boolean := false;
begin
  if p_client_id is null then
    raise exception 'A goal needs a client id.';
  end if;

  select * into m from matches where id = p_match_id for update;

  if not found or not public.gs_can_score(m.tournament_id, p_token) then
    raise exception 'Match not found or you are not allowed to score it.';
  end if;

  -- A retry of a goal that already arrived is not an error.
  select match_id into v_existing_match from goals where client_id = p_client_id;

  if found then
    if v_existing_match <> p_match_id then
      raise exception 'That goal id belongs to another match.';
    end if;

    select id into v_id from goals where client_id = p_client_id;

    return public.gs_live_state(p_match_id)
           || jsonb_build_object('goal_id', v_id, 'duplicate', true);
  end if;

  if m.scoring_mode <> 'EVENTS' then
    raise exception 'Start live scoring for this match first.';
  end if;

  if m.status::text <> 'LIVE' then
    raise exception 'This match is not live. Goals after full time are corrected by the organiser in Fixtures.';
  end if;

  select team_id into v_team from players where id = p_player_id;

  if v_team is null or v_team not in (m.home_team_id, m.away_team_id) then
    raise exception 'That player is not in this match.';
  end if;

  v_minute := coalesce(
    p_minute,
    least(120, greatest(1, floor(extract(epoch from (now() - m.live_started_at)) / 60)::int + 1)));

  if v_minute < 0 or v_minute > 130 then
    raise exception 'The minute must be between 0 and 130.';
  end if;

  insert into goals (match_id, player_id, minute, own_goal, client_id)
  values (p_match_id, p_player_id, v_minute, coalesce(p_own_goal, false), p_client_id)
  returning id into v_id;

  return public.gs_live_state(p_match_id)
         || jsonb_build_object('goal_id', v_id, 'duplicate', v_duplicate);
end;
$$;

create or replace function public.live_undo_goal(
  p_goal_id uuid,
  p_token text default null
) returns jsonb
language plpgsql security definer
set search_path = public
as $$
declare
  g goals;
  m matches;
begin
  select * into g from goals where id = p_goal_id;

  if not found then
    -- Already undone (for example a retried request): nothing to do.
    return jsonb_build_object('removed', false);
  end if;

  select * into m from matches where id = g.match_id for update;

  if not public.gs_can_score(m.tournament_id, p_token) then
    raise exception 'Match not found or you are not allowed to score it.';
  end if;

  if m.scoring_mode <> 'EVENTS' or m.status::text <> 'LIVE' then
    raise exception 'Goals can only be undone while the match is live.';
  end if;

  delete from goals where id = p_goal_id;

  return public.gs_live_state(g.match_id) || jsonb_build_object('removed', true);
end;
$$;

create or replace function public.live_finish(
  p_match_id uuid,
  p_home_pens int default null,
  p_away_pens int default null,
  p_token text default null
) returns jsonb
language plpgsql security definer
set search_path = public
as $$
declare
  m matches;
  v_hp int := p_home_pens;
  v_ap int := p_away_pens;
begin
  select * into m from matches where id = p_match_id for update;

  if not found or not public.gs_can_score(m.tournament_id, p_token) then
    raise exception 'Match not found or you are not allowed to score it.';
  end if;

  if m.status::text = 'FINISHED' then
    return public.gs_live_state(p_match_id);
  end if;

  if m.scoring_mode <> 'EVENTS' or m.status::text <> 'LIVE' then
    raise exception 'This match is not live.';
  end if;

  if m.stage::text <> 'GROUP' and m.home_score = m.away_score then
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

  update matches
     set status = (jsonb_populate_record(null::matches,
                    jsonb_build_object('status', 'FINISHED'))).status,
         home_penalties = v_hp,
         away_penalties = v_ap
   where id = p_match_id;

  if m.stage::text = 'SEMI_FINAL' then
    perform public.gs_advance_knockout(m.tournament_id);
  end if;

  return public.gs_live_state(p_match_id);
end;
$$;

-- Owner only: put a finished live match back to LIVE to fix a mistake.
create or replace function public.live_reopen(p_match_id uuid)
returns jsonb
language plpgsql security definer
set search_path = public
as $$
declare
  m matches;
begin
  select * into m from matches where id = p_match_id for update;

  if not found or not exists (
    select 1 from tournaments where id = m.tournament_id and admin_id = auth.uid()
  ) then
    raise exception 'Match not found or you do not own it.';
  end if;

  if m.scoring_mode <> 'EVENTS' then
    raise exception 'Only live-scored matches can be reopened here. Use Fixtures.';
  end if;

  if m.status::text <> 'FINISHED' then
    raise exception 'This match is not finished.';
  end if;

  if m.stage::text = 'SEMI_FINAL' and exists (
    select 1 from matches
     where tournament_id = m.tournament_id and stage::text in ('FINAL', 'THIRD_PLACE')
  ) then
    raise exception 'This semi-final has already produced the final, so it cannot be reopened.';
  end if;

  update matches
     set status = (jsonb_populate_record(null::matches,
                    jsonb_build_object('status', 'LIVE'))).status,
         home_penalties = null,
         away_penalties = null
   where id = p_match_id;

  return public.gs_live_state(p_match_id);
end;
$$;

-- ---------- 6. Who may call what ----------

do $$
declare
  r record;
begin
  for r in
    select p.oid::regprocedure as sig
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname in ('create_scorekeeper_link', 'live_reopen', 'gs_can_score',
                        'gs_recompute_score', 'gs_goals_sync_score')
  loop
    execute format('revoke execute on function %s from public, anon', r.sig);
    execute format('grant execute on function %s to authenticated, service_role', r.sig);
  end loop;
end $$;

-- Token holders have no account, so these must stay open to visitors; the
-- functions themselves check the token.
grant execute on function public.live_start(uuid, text) to anon, authenticated;
grant execute on function public.live_goal(uuid, uuid, int, boolean, uuid, text) to anon, authenticated;
grant execute on function public.live_undo_goal(uuid, text) to anon, authenticated;
grant execute on function public.live_finish(uuid, int, int, text) to anon, authenticated;
grant execute on function public.get_scorekeeper_link(text) to anon, authenticated;
grant execute on function public.gs_derived_score(uuid) to anon, authenticated;
grant execute on function public.gs_live_state(uuid) to anon, authenticated;
