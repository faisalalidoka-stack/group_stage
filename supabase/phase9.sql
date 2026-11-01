-- Phase 9: draft / published tournaments and announcements.
-- ADDITIVE and safe to run more than once. Run after phase8.sql.
--
--  * Every EXISTING tournament stays public (backfilled as PUBLISHED).
--  * NEW tournaments start as DRAFT: visible only to their organiser, on every
--    table (teams, players, matches, goals, gallery, lineups, news) until the
--    organiser publishes. Captain registration links keep working on drafts.
--  * Announcements ("news") shown on the public tournament page.

-- ---------- 1. Visibility ----------

alter table tournaments
  add column if not exists visibility text not null default 'PUBLISHED',
  add column if not exists published_at timestamptz;

-- Existing rows were just backfilled as PUBLISHED; from now on new ones start as drafts.
alter table tournaments alter column visibility set default 'DRAFT';

update tournaments
   set published_at = coalesce(created_at, now())
 where visibility = 'PUBLISHED' and published_at is null;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'tournaments_visibility_check') then
    alter table tournaments
      add constraint tournaments_visibility_check
      check (visibility in ('DRAFT', 'PUBLISHED'));
  end if;
end $$;

create or replace function public.gs_tournaments_stamp_published()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.visibility = 'PUBLISHED' and old.visibility is distinct from 'PUBLISHED' then
    new.published_at := now();
  end if;

  return new;
end;
$$;

drop trigger if exists gs_tournaments_stamp_published on tournaments;
create trigger gs_tournaments_stamp_published
  before update on tournaments
  for each row execute function public.gs_tournaments_stamp_published();

-- Visible = published, or you are the organiser. SECURITY DEFINER so the
-- check does not depend on (or loop through) the caller's own row access.
create or replace function public.gs_tournament_visible(p_id uuid)
returns boolean
language sql stable security definer
set search_path = public
as $$
  select exists (
    select 1 from tournaments t
     where t.id = p_id
       and (t.visibility = 'PUBLISHED' or t.admin_id = auth.uid()));
$$;

create or replace function public.gs_team_visible(p_id uuid)
returns boolean
language sql stable security definer
set search_path = public
as $$
  select exists (
    select 1
      from teams x
      join tournaments t on t.id = x.tournament_id
     where x.id = p_id
       and (t.visibility = 'PUBLISHED' or t.admin_id = auth.uid()));
$$;

create or replace function public.gs_match_visible(p_id uuid)
returns boolean
language sql stable security definer
set search_path = public
as $$
  select exists (
    select 1
      from matches m
      join tournaments t on t.id = m.tournament_id
     where m.id = p_id
       and (t.visibility = 'PUBLISHED' or t.admin_id = auth.uid()));
$$;

grant execute on function public.gs_tournament_visible(uuid) to anon, authenticated, service_role;
grant execute on function public.gs_team_visible(uuid) to anon, authenticated, service_role;
grant execute on function public.gs_match_visible(uuid) to anon, authenticated, service_role;

-- The public-read policies now respect drafts. Organiser policies are unchanged.
drop policy if exists "public can read tournaments" on tournaments;
create policy "public can read tournaments"
on tournaments for select
using (visibility = 'PUBLISHED' or admin_id = auth.uid());

drop policy if exists "public can read teams" on teams;
create policy "public can read teams"
on teams for select
using (public.gs_tournament_visible(tournament_id));

drop policy if exists "public can read players" on players;
create policy "public can read players"
on players for select
using (public.gs_team_visible(team_id));

drop policy if exists "public can read matches" on matches;
create policy "public can read matches"
on matches for select
using (public.gs_tournament_visible(tournament_id));

drop policy if exists "public can read goals" on goals;
create policy "public can read goals"
on goals for select
using (public.gs_match_visible(match_id));

drop policy if exists "public can read gallery" on gallery_images;
create policy "public can read gallery"
on gallery_images for select
using (public.gs_tournament_visible(tournament_id));

drop policy if exists "public reads published lineups" on lineups;
create policy "public reads published lineups"
on lineups for select to anon, authenticated
using (status = 'PUBLISHED' and public.gs_tournament_visible(tournament_id));

drop policy if exists "public reads published lineup players" on lineup_players;
create policy "public reads published lineup players"
on lineup_players for select to anon, authenticated
using (
  exists (
    select 1 from lineups l
     where l.id = lineup_players.lineup_id
       and l.status = 'PUBLISHED'
       and public.gs_tournament_visible(l.tournament_id)
  )
);

-- ---------- 2. Announcements ----------

create table if not exists announcements (
  id uuid primary key default gen_random_uuid(),
  tournament_id uuid not null references tournaments(id) on delete cascade,
  title text check (title is null or char_length(title) <= 80),
  body text not null check (char_length(btrim(body)) between 1 and 1000),
  pinned boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists announcements_tournament_idx
  on announcements (tournament_id, pinned desc, created_at desc);

alter table announcements enable row level security;

drop policy if exists "public reads announcements" on announcements;
create policy "public reads announcements"
on announcements for select
using (public.gs_tournament_visible(tournament_id));

drop policy if exists "owners insert announcements" on announcements;
create policy "owners insert announcements"
on announcements for insert to authenticated
with check (
  exists (select 1 from tournaments t
           where t.id = announcements.tournament_id and t.admin_id = auth.uid())
);

drop policy if exists "owners update announcements" on announcements;
create policy "owners update announcements"
on announcements for update to authenticated
using (
  exists (select 1 from tournaments t
           where t.id = announcements.tournament_id and t.admin_id = auth.uid())
)
with check (
  exists (select 1 from tournaments t
           where t.id = announcements.tournament_id and t.admin_id = auth.uid())
);

drop policy if exists "owners delete announcements" on announcements;
create policy "owners delete announcements"
on announcements for delete to authenticated
using (
  exists (select 1 from tournaments t
           where t.id = announcements.tournament_id and t.admin_id = auth.uid())
);

create or replace function public.gs_announcements_guard()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    if (select count(*) from announcements where tournament_id = new.tournament_id) >= 100 then
      raise exception 'A tournament can have at most 100 announcements. Delete some old ones first.';
    end if;
  else
    if new.tournament_id is distinct from old.tournament_id then
      raise exception 'An announcement cannot move to another tournament.';
    end if;

    new.updated_at := now();
  end if;

  return new;
end;
$$;

drop trigger if exists gs_announcements_guard on announcements;
create trigger gs_announcements_guard
  before insert or update on announcements
  for each row execute function public.gs_announcements_guard();

-- ---------- 3. Scoring needs a public tournament ----------
-- A scorekeeper has no account, so they read the tournament like any visitor.
-- Live scoring and scorekeeper links therefore require a published tournament.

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
  if not exists (select 1 from tournaments
                  where id = p_tournament_id and visibility = 'PUBLISHED') then
    raise exception 'Publish the tournament before creating scorekeeper links.';
  end if;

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
    when t.visibility <> 'PUBLISHED' then 'draft'
    else null
  end;

  return jsonb_build_object(
    'valid', v_reason is null,
    'reason', v_reason,
    'tournament_id', case when v_reason is null then t.id end,
    'tournament_name', case when v_reason is null or v_reason = 'draft' then t.name end,
    'slug', t.public_slug,
    'label', lk.label,
    'expires_at', lk.expires_at
  );
end;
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

  if not exists (select 1 from tournaments
                  where id = m.tournament_id and visibility = 'PUBLISHED') then
    raise exception 'Publish the tournament before scoring live, so followers can watch.';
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

-- ---------- 4. Who may call what ----------
-- Same grants as before (create_or_replace keeps them); stated again so this
-- file is correct on its own.

revoke execute on function public.create_scorekeeper_link(uuid, text, timestamptz) from public, anon;
grant execute on function public.create_scorekeeper_link(uuid, text, timestamptz) to authenticated, service_role;
grant execute on function public.get_scorekeeper_link(text) to anon, authenticated;
grant execute on function public.live_start(uuid, text) to anon, authenticated;
