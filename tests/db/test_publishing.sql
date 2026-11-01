-- Draft / published tournaments and announcements (phase9). Rolled back at the end.
\set ON_ERROR_STOP on
begin;
\i tests/db/_helpers.sql

select pg_temp.as_super();
insert into auth.users (id, email) values
  ('aaaaaaaa-0000-0000-0000-000000000001', 'a@test'),
  ('bbbbbbbb-0000-0000-0000-000000000002', 'b@test');

-- ---- A and B each create a tournament: both start as DRAFT ----
select pg_temp.as_user('aaaaaaaa-0000-0000-0000-000000000001');
select public.create_tournament('Cup A', 'cup-a', null, array['A1','A2','A3'],
  '[{"home":0,"away":1,"round":1},{"home":0,"away":2,"round":2},{"home":1,"away":2,"round":3}]'::jsonb);
insert into players (team_id, name, number)
  select id, name || ' p' || n, n from teams, generate_series(1, 5) n
  where tournament_id = (select id from tournaments where public_slug = 'cup-a');

select pg_temp.as_user('bbbbbbbb-0000-0000-0000-000000000002');
select public.create_tournament('Cup B', 'cup-b', null, array['B1','B2','B3'],
  '[{"home":0,"away":1,"round":1},{"home":0,"away":2,"round":2},{"home":1,"away":2,"round":3}]'::jsonb);
insert into players (team_id, name, number)
  select id, name || ' p' || n, n from teams, generate_series(1, 2) n
  where tournament_id = (select id from tournaments where public_slug = 'cup-b');

select pg_temp.as_super();
create temp table ctx as select
  (select id from tournaments where public_slug = 'cup-a') as ta,
  (select id from tournaments where public_slug = 'cup-b') as tb,
  (select id from matches where tournament_id = (select id from tournaments where public_slug='cup-a') and round_number = 1) as ma;
grant select on ctx to anon, authenticated;
create function pg_temp.pid(n text) returns uuid language sql as $$ select id from players where name = n $$;
grant execute on function pg_temp.pid(text) to anon, authenticated;

select pg_temp.expect_true('a new tournament starts as a draft',
  $$select count(*) = 2 from tournaments where visibility = 'DRAFT'$$);

-- A fills the draft with content: a goal, a gallery photo, a published lineup, news
select pg_temp.as_user('aaaaaaaa-0000-0000-0000-000000000001');
select public.set_match_size((select ta from ctx), 5);
select public.save_match_result((select ma from ctx), 1, 0, 'FINISHED', null, null, null, null,
  jsonb_build_array(jsonb_build_object('player_id', pg_temp.pid('A1 p1'), 'minute', 7)));
insert into gallery_images (tournament_id, image_url) values ((select ta from ctx), 'https://x/y.jpg');
select public.save_lineup((select ma from ctx), (select id from teams where name = 'A1'), '2-2',
  (select jsonb_agg(jsonb_build_object('player_id', id, 'slot', rn - 1,
     'position', case when rn = 1 then 'GK' when rn <= 3 then 'DEF' else 'MID' end))
   from (select id, row_number() over (order by number) rn from players
          where team_id = (select id from teams where name = 'A1')) q),
  '[]', true);
insert into announcements (tournament_id, title, body, pinned)
  values ((select ta from ctx), 'Kick-off moved', 'Saturday games start at 10am.', true);

-- ================= Draft: nobody but the organiser sees it =================
select pg_temp.as_anon();
select pg_temp.expect_count('visitor sees no draft tournament', $$select count(*) from tournaments$$, 0);
select pg_temp.expect_count('visitor sees no draft teams',      $$select count(*) from teams$$, 0);
select pg_temp.expect_count('visitor sees no draft players',    $$select count(*) from players$$, 0);
select pg_temp.expect_count('visitor sees no draft matches',    $$select count(*) from matches$$, 0);
select pg_temp.expect_count('visitor sees no draft goals',      $$select count(*) from goals$$, 0);
select pg_temp.expect_count('visitor sees no draft gallery',    $$select count(*) from gallery_images$$, 0);
select pg_temp.expect_count('visitor sees no draft lineups',    $$select count(*) from lineups$$, 0);
select pg_temp.expect_count('visitor sees no draft lineup players', $$select count(*) from lineup_players$$, 0);
select pg_temp.expect_count('visitor sees no draft announcements', $$select count(*) from announcements$$, 0);

select pg_temp.as_user('bbbbbbbb-0000-0000-0000-000000000002');
select pg_temp.expect_count('another organiser sees only their own draft',
  $$select count(*) from tournaments$$, 1);
select pg_temp.expect_count('another organiser cannot see A''s draft teams',
  $$select count(*) from teams where tournament_id = (select ta from ctx)$$, 0);
select pg_temp.expect_count('another organiser cannot see A''s draft matches or goals',
  $$select (select count(*) from matches where tournament_id = (select ta from ctx))
         + (select count(*) from goals)$$, 0);
select pg_temp.expect_count('another organiser cannot see A''s draft announcements',
  $$select count(*) from announcements$$, 0);
select pg_temp.expect_count('another organiser cannot see A''s draft lineups',
  $$select count(*) from lineups$$, 0);

select pg_temp.as_user('aaaaaaaa-0000-0000-0000-000000000001');
select pg_temp.expect_true('the organiser sees everything in their draft',
  $$select (select count(*) from tournaments) = 1
      and (select count(*) from teams) = 3
      and (select count(*) from players) = 15
      and (select count(*) from matches) = 3
      and (select count(*) from goals) = 1
      and (select count(*) from gallery_images) = 1
      and (select count(*) from lineups) = 1
      and (select count(*) from lineup_players) = 5
      and (select count(*) from announcements) = 1$$);

-- ---- Registration still works while it is a draft ----
select public.create_registration_link((select ta from ctx), (select id from teams where name = 'A2'),
  now() + interval '1 day', 5);
select pg_temp.as_super();
create temp table lk as select token from team_registration_links limit 1;
grant select on lk to anon;
select pg_temp.as_anon();
select pg_temp.expect_true('a captain link works on a draft',
  $$select (public.get_registration_link((select token from lk))->>'valid')::boolean$$);
select pg_temp.expect_count('and a captain can submit players to a draft',
  $$select public.submit_registration((select token from lk), 'Coach', '[{"name":"Cap One","number":50}]')$$, 1);

-- ---- Scoring and scorekeepers need a published tournament ----
select pg_temp.as_user('aaaaaaaa-0000-0000-0000-000000000001');
select pg_temp.expect_fail('no scorekeeper link for a draft',
  $$select public.create_scorekeeper_link((select ta from ctx), 'x', now() + interval '1 day')$$, 'Publish');
select pg_temp.expect_fail('no live scoring for a draft',
  $$select public.live_start((select id from matches where tournament_id = (select ta from ctx) and round_number = 2))$$, 'Publish');

-- ================= Publishing =================
select pg_temp.as_user('bbbbbbbb-0000-0000-0000-000000000002');
select pg_temp.expect_count('another organiser cannot publish A''s tournament',
  $$with u as (update tournaments set visibility = 'PUBLISHED' where id = (select ta from ctx) returning 1) select count(*) from u$$, 0);
select pg_temp.as_user('aaaaaaaa-0000-0000-0000-000000000001');
select pg_temp.expect_fail('only DRAFT and PUBLISHED are allowed',
  $$update tournaments set visibility = 'HIDDEN' where id = (select ta from ctx)$$);
select pg_temp.expect_count('the organiser publishes',
  $$with u as (update tournaments set visibility = 'PUBLISHED' where id = (select ta from ctx) returning 1) select count(*) from u$$, 1);

select pg_temp.as_anon();
select pg_temp.expect_true('visitors now see the published tournament and all of its content',
  $$select (select count(*) from tournaments) = 1
      and (select count(*) from teams) = 3
      and (select count(*) from players where team_id in (select id from teams)) >= 15
      and (select count(*) from matches) = 3
      and (select count(*) from goals) = 1
      and (select count(*) from gallery_images) = 1
      and (select count(*) from lineups) = 1
      and (select count(*) from lineup_players) = 5
      and (select count(*) from announcements) = 1$$);
select pg_temp.expect_count('B''s draft stays hidden while A is public',
  $$select count(*) from tournaments where public_slug = 'cup-b'$$, 0);
select pg_temp.expect_count('B''s draft players stay hidden too',
  $$select count(*) from players where name like 'B%'$$, 0);
select pg_temp.expect_true('publishing stamped the date',
  $$select published_at is not null from tournaments where public_slug = 'cup-a'$$);

select pg_temp.as_user('aaaaaaaa-0000-0000-0000-000000000001');
select pg_temp.expect_ok('scorekeeper links work once published',
  $$select public.create_scorekeeper_link((select ta from ctx), 'Pitch 1', now() + interval '1 day')$$);
select pg_temp.expect_ok('and live scoring can start',
  $$select public.live_start((select id from matches where tournament_id = (select ta from ctx) and round_number = 2))$$);

-- ---- Unpublish hides it again ----
select pg_temp.expect_count('the organiser can take it back to draft',
  $$with u as (update tournaments set visibility = 'DRAFT' where id = (select ta from ctx) returning 1) select count(*) from u$$, 1);
select pg_temp.as_anon();
select pg_temp.expect_count('visitors lose access again',
  $$select (select count(*) from tournaments) + (select count(*) from matches) + (select count(*) from goals)
        + (select count(*) from announcements)$$, 0);
select pg_temp.as_super();
create temp table sk as select token from scorekeeper_links limit 1;
grant select on sk to anon;
select pg_temp.as_anon();
select pg_temp.expect_true('a scorekeeper link says the tournament is a draft again',
  $$select public.get_scorekeeper_link((select token from sk))->>'reason' = 'draft'$$);

-- ================= Announcements =================
select pg_temp.as_user('aaaaaaaa-0000-0000-0000-000000000001');
update tournaments set visibility = 'PUBLISHED' where id = (select ta from ctx);

select pg_temp.expect_ok('the organiser can post news',
  $$insert into announcements (tournament_id, title, body) values ((select ta from ctx), 'Semi-finals', 'Semi-finals on Sunday.')$$);
select pg_temp.expect_ok('title is optional',
  $$insert into announcements (tournament_id, body) values ((select ta from ctx), 'Bring your own water bottle.')$$);
select pg_temp.expect_fail('a title over 80 characters is refused',
  $$insert into announcements (tournament_id, title, body) values ((select ta from ctx), repeat('x', 81), 'hi')$$);
select pg_temp.expect_fail('an empty message is refused',
  $$insert into announcements (tournament_id, body) values ((select ta from ctx), '   ')$$);
select pg_temp.expect_fail('a message over 1000 characters is refused',
  $$insert into announcements (tournament_id, body) values ((select ta from ctx), repeat('x', 1001))$$);
select pg_temp.expect_ok('the organiser can edit news',
  $$update announcements set pinned = true where body like 'Bring%'$$);
select pg_temp.expect_fail('news cannot be moved to another tournament',
  $$update announcements set tournament_id = (select tb from ctx) where body like 'Bring%'$$);

select pg_temp.as_user('bbbbbbbb-0000-0000-0000-000000000002');
select pg_temp.expect_fail('another organiser cannot post news on A''s tournament',
  $$insert into announcements (tournament_id, body) values ((select ta from ctx), 'hacked')$$);
select pg_temp.expect_count('another organiser cannot edit A''s news',
  $$with u as (update announcements set body = 'hacked' returning 1) select count(*) from u$$, 0);
select pg_temp.expect_count('another organiser cannot delete A''s news',
  $$with d as (delete from announcements returning 1) select count(*) from d$$, 0);

select pg_temp.as_anon();
select pg_temp.expect_true('visitors can read the news of a published tournament',
  $$select count(*) = 3 from announcements$$);
select pg_temp.expect_fail('visitors cannot post news',
  $$insert into announcements (tournament_id, body) values ((select ta from ctx), 'spam')$$);
select pg_temp.expect_count('visitors cannot edit or delete news',
  $$with u as (update announcements set body = 'x' returning 1),
         d as (delete from announcements returning 1)
    select (select count(*) from u) + (select count(*) from d)$$, 0);

select pg_temp.as_super();
insert into announcements (tournament_id, body)
  select (select ta from ctx), 'filler ' || n from generate_series(1, 97) n;
select pg_temp.as_user('aaaaaaaa-0000-0000-0000-000000000001');
select pg_temp.expect_fail('at most 100 announcements per tournament',
  $$insert into announcements (tournament_id, body) values ((select ta from ctx), 'one too many')$$, '100');
select pg_temp.expect_ok('the organiser can delete news',
  $$delete from announcements where body = 'filler 1'$$);

select pg_temp.as_super();
select pg_temp.expect_count('announcements have row level security, and so does everything else',
  $$select count(*) from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity$$, 0);

do $$
begin
  raise notice '--- % passed, % failed ---',
    current_setting('gs_test.passes'), current_setting('gs_test.fails');
  if current_setting('gs_test.fails')::int > 0 then
    raise exception 'publishing tests failed';
  end if;
end $$;
rollback;
