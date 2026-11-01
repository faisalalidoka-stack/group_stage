-- LOCAL TEST HARNESS ONLY.
-- The original base tables were created before phase1.sql and are not in the
-- repository, so this file RECONSTRUCTS them from how the app uses them.
-- Foreign keys are deliberately strict (no cascades) because phase1's
-- delete_tournament deletes children by hand. For a faithful check, replace
-- this file with `pg_dump --schema-only` of your real database.
--
-- Set :stage_enums to 1 to make matches.status / matches.stage real enums.

\if :{?stage_enums}
\else
\set stage_enums 0
\endif

\if :stage_enums
create type match_status as enum ('SCHEDULED', 'LIVE', 'FINISHED');
create type match_stage as enum ('GROUP', 'SEMI_FINAL', 'THIRD_PLACE', 'FINAL');
\set status_type match_status
\set stage_type match_stage
\else
\set status_type text
\set stage_type text
\endif

create table tournaments (
  id uuid primary key default gen_random_uuid(),
  admin_id uuid not null references auth.users(id),
  name text not null,
  format text not null default 'ROUND_ROBIN',
  public_slug text not null unique,
  created_at timestamptz not null default now()
);

create table teams (
  id uuid primary key default gen_random_uuid(),
  tournament_id uuid not null references tournaments(id),
  name text not null,
  logo_url text,
  created_at timestamptz not null default now()
);

create table players (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references teams(id),
  name text not null,
  number int,
  created_at timestamptz not null default now()
);

create table matches (
  id uuid primary key default gen_random_uuid(),
  tournament_id uuid not null references tournaments(id),
  home_team_id uuid not null references teams(id),
  away_team_id uuid not null references teams(id),
  home_score int not null default 0,
  away_score int not null default 0,
  status :status_type not null default 'SCHEDULED',
  stage :stage_type not null default 'GROUP',
  round_number int not null default 1,
  scheduled_at timestamptz,
  location text,
  referee_name text,
  mvp_player_id uuid references players(id),
  created_at timestamptz not null default now()
);

create table goals (
  id uuid primary key default gen_random_uuid(),
  match_id uuid not null references matches(id),
  player_id uuid not null references players(id),
  minute int not null default 0
);

create table gallery_images (
  id uuid primary key default gen_random_uuid(),
  tournament_id uuid not null references tournaments(id),
  image_url text not null,
  caption text,
  created_at timestamptz not null default now()
);
