-- Phase 7: security hardening. ADDITIVE and safe to run more than once.
-- Run after phase6.sql. No existing tournament, team, player, match or photo
-- is changed. Every check below only applies to NEW writes.
--
--  1. Records can no longer point at another organiser's data (goals,
--     player of the match, lineups, matches) and a match's tournament / stage
--     can no longer be rewritten by hand.
--  2. Knockout matches can only be saved through save_knockout_result.
--  3. Captain registration: per-link and per-network throttling, a hard cap
--     for links with no slot limit, stricter photo checks, an upload cap per
--     link and an optional pinned storage origin.
--  4. Gallery bucket limits (size and image types).
--  5. A clean-up helper for orphaned captain photos (service role only).
--  6. Owner-only functions are no longer executable by signed-out visitors.

-- ---------- 1. Integrity triggers ----------

create or replace function public.gs_matches_integrity()
returns trigger
language plpgsql
security invoker
set search_path = public
as $$
begin
  if tg_op = 'UPDATE' then
    if new.tournament_id is distinct from old.tournament_id then
      raise exception 'A match cannot be moved to another tournament.';
    end if;

    if new.stage::text is distinct from old.stage::text then
      raise exception 'A match cannot change stage.';
    end if;
  end if;

  if tg_op = 'INSERT'
     or new.home_team_id is distinct from old.home_team_id
     or new.away_team_id is distinct from old.away_team_id then
    if new.home_team_id = new.away_team_id then
      raise exception 'A team cannot play itself.';
    end if;

    if not exists (select 1 from teams
                    where id = new.home_team_id
                      and tournament_id = new.tournament_id)
       or not exists (select 1 from teams
                       where id = new.away_team_id
                         and tournament_id = new.tournament_id) then
      raise exception 'Both teams must belong to the match''s tournament.';
    end if;
  end if;

  if new.mvp_player_id is not null
     and (tg_op = 'INSERT'
          or new.mvp_player_id is distinct from old.mvp_player_id
          or new.home_team_id is distinct from old.home_team_id
          or new.away_team_id is distinct from old.away_team_id) then
    if not exists (select 1 from players
                    where id = new.mvp_player_id
                      and team_id in (new.home_team_id, new.away_team_id)) then
      raise exception 'The player of the match must belong to one of the two teams.';
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists gs_matches_integrity on matches;
create trigger gs_matches_integrity
  before insert or update on matches
  for each row execute function public.gs_matches_integrity();

create or replace function public.gs_teams_integrity()
returns trigger
language plpgsql
security invoker
set search_path = public
as $$
begin
  if new.tournament_id is distinct from old.tournament_id then
    raise exception 'A team cannot be moved to another tournament.';
  end if;

  return new;
end;
$$;

drop trigger if exists gs_teams_integrity on teams;
create trigger gs_teams_integrity
  before update on teams
  for each row execute function public.gs_teams_integrity();

create or replace function public.gs_goals_integrity()
returns trigger
language plpgsql
security invoker
set search_path = public
as $$
begin
  if not exists (
    select 1
    from matches m
    join players p on p.id = new.player_id
    where m.id = new.match_id
      and p.team_id in (m.home_team_id, m.away_team_id)
  ) then
    raise exception 'Every goal scorer must belong to one of the teams in this match.';
  end if;

  return new;
end;
$$;

drop trigger if exists gs_goals_integrity on goals;
create trigger gs_goals_integrity
  before insert or update of match_id, player_id on goals
  for each row execute function public.gs_goals_integrity();

create or replace function public.gs_lineups_integrity()
returns trigger
language plpgsql
security invoker
set search_path = public
as $$
begin
  if not exists (
    select 1 from matches m
    where m.id = new.match_id
      and m.tournament_id = new.tournament_id
      and new.team_id in (m.home_team_id, m.away_team_id)
  ) then
    raise exception 'That team is not playing in this match.';
  end if;

  return new;
end;
$$;

drop trigger if exists gs_lineups_integrity on lineups;
create trigger gs_lineups_integrity
  before insert or update of match_id, team_id, tournament_id on lineups
  for each row execute function public.gs_lineups_integrity();

create or replace function public.gs_lineup_players_integrity()
returns trigger
language plpgsql
security invoker
set search_path = public
as $$
begin
  if not exists (
    select 1
    from lineups l
    join players p on p.id = new.player_id
    where l.id = new.lineup_id and p.team_id = l.team_id
  ) then
    raise exception 'Every player must belong to the selected team.';
  end if;

  return new;
end;
$$;

drop trigger if exists gs_lineup_players_integrity on lineup_players;
create trigger gs_lineup_players_integrity
  before insert or update of lineup_id, player_id on lineup_players
  for each row execute function public.gs_lineup_players_integrity();

-- ---------- 2. Knockout matches are saved only by save_knockout_result ----------
-- save_match_result is unchanged for group matches. For any other stage it
-- now refuses unless save_knockout_result (which enforces the shootout and
-- locking rules) is the caller; the flag lives only inside that transaction.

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
    -- populate_record keeps this working whether status is text or an enum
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

  insert into goals (match_id, player_id, minute)
  select p_match_id, g.player_id, g.minute
  from jsonb_to_recordset(coalesce(p_goals, '[]'::jsonb))
       as g(player_id uuid, minute int);
end;
$$;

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

  perform set_config('gs.allow_knockout_save', '1', true);

  perform public.save_match_result(
    p_match_id, p_home, p_away, p_status, p_location,
    p_referee, p_scheduled, p_mvp, p_goals);

  perform set_config('gs.allow_knockout_save', '', true);

  update matches
     set home_penalties = v_hp, away_penalties = v_ap
   where id = p_match_id;

  if m.stage::text = 'SEMI_FINAL' then
    perform public.gs_advance_knockout(m.tournament_id);
  end if;
end;
$$;

-- ---------- 3. Captain registration hardening ----------

-- Private settings (no policies, no API access: SQL editor / service role only).
-- Optional: pin captain photos to your own project, e.g.
--   insert into app_config (key, value)
--   values ('storage_origin', 'https://YOUR-PROJECT.supabase.co')
--   on conflict (key) do update set value = excluded.value;
create table if not exists app_config (
  key text primary key,
  value text not null
);

alter table app_config enable row level security;
revoke all on app_config from anon, authenticated;

-- Who submitted, as a one-way hash, so floods can be throttled per network.
alter table player_registration_submissions
  add column if not exists submitted_ip text;

create index if not exists reg_subs_ip_idx
  on player_registration_submissions (submitted_ip, submitted_at);
create index if not exists reg_subs_link_time_idx
  on player_registration_submissions (link_id, submitted_at);

-- Hashed caller address from the request headers (null when unavailable).
create or replace function public.gs_request_ip()
returns text
language plpgsql stable
set search_path = public
as $$
declare
  h jsonb;
  v text;
begin
  begin
    h := nullif(current_setting('request.headers', true), '')::jsonb;
  exception when others then
    return null;
  end;

  if h is null then
    return null;
  end if;

  v := nullif(trim(coalesce(h->>'cf-connecting-ip', '')), '');

  if v is null then
    -- the last entry is the one added by the platform's own proxy
    v := nullif(trim(regexp_replace(coalesce(h->>'x-forwarded-for', ''), '^.*,', '')), '');
  end if;

  return case when v is null then null else md5(left(v, 64)) end;
end;
$$;

-- Upload allowed: the link is open AND it has not already stored too many files.
create or replace function public.link_upload_allowed(p_token text)
returns boolean
language sql stable security definer
set search_path = public
as $$
  select public.link_is_open(p_token)
     and (select count(*) from storage.objects o
           where o.bucket_id = 'registration-photos'
             and starts_with(o.name, p_token || '/')) < 300;
$$;

drop policy if exists "open links accept photo uploads" on storage.objects;
create policy "open links accept photo uploads"
on storage.objects for insert
to anon, authenticated
with check (
  bucket_id = 'registration-photos'
  and array_length(string_to_array(name, '/'), 1) = 2
  and public.link_upload_allowed(split_part(name, '/', 1))
);

-- Same behaviour as phase3 plus: throttling, a cap for unlimited links and
-- stricter photo checks. Error messages the page already understands are kept.
create or replace function public.submit_registration(
  p_token text,
  p_submitted_by text,
  p_players jsonb
) returns int
language plpgsql security definer
set search_path = public
as $$
declare
  lk team_registration_links;
  v_used int;
  v_count int;
  v_by text := nullif(left(trim(coalesce(p_submitted_by, '')), 80), '');
  v_ip text := public.gs_request_ip();
  v_origin text;
  v_item jsonb;
  v_name text;
  v_num int;
  v_photo text;
  v_file text;
  v_seen_nums int[] := '{}';
  v_seen_names text[] := '{}';
begin
  select * into lk
  from team_registration_links
  where token = p_token
  for update;

  if not found then
    raise exception 'This registration link is not valid.';
  end if;
  if lk.revoked_at is not null then
    raise exception 'This registration link has been closed by the organiser.';
  end if;
  if lk.expires_at <= now() then
    raise exception 'This registration link has expired.';
  end if;

  if jsonb_typeof(p_players) is distinct from 'array'
     or jsonb_array_length(p_players) = 0 then
    raise exception 'Add at least one player.';
  end if;

  v_count := jsonb_array_length(p_players);

  if v_count > 30 then
    raise exception 'You can submit at most 30 players at a time.';
  end if;

  select count(*) into v_used
  from player_registration_submissions
  where link_id = lk.id and status <> 'REJECTED';

  if lk.max_submissions is not null
     and v_used + v_count > lk.max_submissions then
    raise exception 'This link only has % player slot(s) left.',
      greatest(lk.max_submissions - v_used, 0);
  end if;

  -- Links with no limit still stop at 200 players.
  if lk.max_submissions is null and v_used + v_count > 200 then
    raise exception 'This link has reached its limit of 200 players. Ask the organiser for a new link.';
  end if;

  -- Throttle: 60 players per link per 10 minutes, 300 per network per hour.
  if (select count(*) from player_registration_submissions
       where link_id = lk.id
         and submitted_at > now() - interval '10 minutes') + v_count > 60 then
    raise exception 'Too many submissions in a short time. Please wait a few minutes and try again.';
  end if;

  if v_ip is not null
     and (select count(*) from player_registration_submissions
           where submitted_ip = v_ip
             and submitted_at > now() - interval '1 hour') + v_count > 300 then
    raise exception 'Too many submissions from this network. Please wait a while and try again.';
  end if;

  select value into v_origin from app_config where key = 'storage_origin';

  for v_item in select value from jsonb_array_elements(p_players) loop
    v_name := trim(coalesce(v_item->>'name', ''));

    if v_name = '' or char_length(v_name) > 80 then
      raise exception 'Every player needs a name (80 characters at most).';
    end if;

    begin
      v_num := (v_item->>'number')::int;
    exception when others then
      v_num := null;
    end;

    if v_num is null or v_num < 0 or v_num > 99 then
      raise exception 'Every player needs a shirt number from 0 to 99 (%).', v_name;
    end if;

    if v_num = any(v_seen_nums) then
      raise exception 'Shirt number % is used twice in this submission.', v_num;
    end if;
    if lower(v_name) = any(v_seen_names) then
      raise exception '% appears twice in this submission.', v_name;
    end if;

    if exists (select 1 from players
                 where team_id = lk.team_id and number = v_num)
       or exists (select 1 from player_registration_submissions
                    where team_id = lk.team_id
                      and status = 'PENDING' and number = v_num) then
      raise exception 'Shirt number % is already taken.', v_num;
    end if;

    if exists (select 1 from players
                 where team_id = lk.team_id and lower(name) = lower(v_name))
       or exists (select 1 from player_registration_submissions
                    where team_id = lk.team_id
                      and status = 'PENDING' and lower(name) = lower(v_name)) then
      raise exception '% is already registered for this team.', v_name;
    end if;

    -- Only photos that were really uploaded through this very link:
    -- plain URL, this link's folder, a simple file name, and the file exists.
    v_photo := nullif(v_item->>'photo_url', '');

    if v_photo is not null then
      if v_photo !~ ('^https?://[A-Za-z0-9.:-]+/storage/v1/object/public/registration-photos/'
                     || p_token || '/[A-Za-z0-9._-]+$') then
        raise exception 'Invalid photo.';
      end if;

      if v_origin is not null and v_origin <> ''
         and left(v_photo, char_length(rtrim(v_origin, '/')) + 1)
             <> rtrim(v_origin, '/') || '/' then
        raise exception 'Invalid photo.';
      end if;

      v_file := substring(v_photo from '[^/]+$');

      if not exists (
        select 1 from storage.objects o
         where o.bucket_id = 'registration-photos'
           and o.name = p_token || '/' || v_file
      ) then
        raise exception 'Invalid photo.';
      end if;
    end if;

    v_seen_nums := v_seen_nums || v_num;
    v_seen_names := v_seen_names || lower(v_name);

    insert into player_registration_submissions
      (link_id, tournament_id, team_id, name, number, photo_url,
       submitted_by, submitted_ip)
    values
      (lk.id, lk.tournament_id, lk.team_id, v_name, v_num, v_photo,
       v_by, v_ip);
  end loop;

  return v_count;
end;
$$;

-- ---------- 4. Gallery bucket limits ----------
-- The app already compresses uploads to small JPEGs; this stops anything else.

update storage.buckets
   set file_size_limit = 5242880,
       allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp']
 where id = 'league-gallery';

-- ---------- 5. Orphaned captain photos (service role only) ----------
-- Files in registration-photos that no pending/approved submission and no
-- player points at, older than p_min_age. scripts/cleanup-orphan-photos.mjs
-- lists them and (with --delete) removes them through the Storage API.

create or replace function public.orphaned_registration_photos(
  p_min_age interval default interval '24 hours'
) returns table (object_name text, created_at timestamptz)
language sql stable security definer
set search_path = public
as $$
  select o.name, o.created_at
  from storage.objects o
  where o.bucket_id = 'registration-photos'
    and o.created_at < now() - p_min_age
    and not exists (
      select 1 from player_registration_submissions s
       where s.status <> 'REJECTED'
         and strpos(s.photo_url, '/registration-photos/' || o.name) > 0)
    and not exists (
      select 1 from players p
       where strpos(p.photo_url, '/registration-photos/' || o.name) > 0)
  order by o.created_at;
$$;

-- ---------- 5b. Privacy: forget network hashes after a while ----------
-- Only the last hour is needed for throttling. Schedule this daily (see
-- docs/STEP7.md) or run it by hand.

create or replace function public.purge_old_submission_ips(
  p_age interval default interval '30 days'
) returns int
language plpgsql security definer
set search_path = public
as $$
declare
  v_n int;
begin
  update player_registration_submissions
     set submitted_ip = null
   where submitted_ip is not null
     and submitted_at < now() - p_age;

  get diagnostics v_n = row_count;

  return v_n;
end;
$$;

revoke execute on function public.purge_old_submission_ips(interval)
  from public, anon, authenticated;
grant execute on function public.purge_old_submission_ips(interval) to service_role;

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
      and p.proname in (
        'create_tournament', 'save_match_result', 'delete_tournament',
        'set_match_size', 'save_lineup', 'create_registration_link',
        'review_submission', 'owns_link_token', 'generate_knockout',
        'save_knockout_result', 'reset_knockout', 'gs_match_winner',
        'gs_match_loser', 'gs_new_knockout_match', 'gs_advance_knockout')
  loop
    execute format('revoke execute on function %s from public, anon', r.sig);
    execute format('grant execute on function %s to authenticated, service_role', r.sig);
  end loop;
end $$;

revoke execute on function public.orphaned_registration_photos(interval)
  from public, anon, authenticated;
grant execute on function public.orphaned_registration_photos(interval) to service_role;

grant execute on function public.gs_request_ip() to anon, authenticated;
grant execute on function public.link_upload_allowed(text) to anon, authenticated;
grant execute on function public.submit_registration(text, text, jsonb) to anon, authenticated;
