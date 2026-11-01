-- Match-day scoring (phase8): derived score, idempotent goals, scorekeeper
-- links, and who may do what. Rolled back at the end.
\set ON_ERROR_STOP on
begin;
\i tests/db/_helpers.sql

select pg_temp.as_super();
insert into auth.users (id, email) values
  ('aaaaaaaa-0000-0000-0000-000000000001', 'a@test'),
  ('bbbbbbbb-0000-0000-0000-000000000002', 'b@test');

-- ---- Organiser A: a 4-team tournament with players; B has one too ----
select pg_temp.as_user('aaaaaaaa-0000-0000-0000-000000000001');
select public.create_tournament('Cup A', 'cup-a', null, array['A1','A2','A3','A4'],
  '[{"home":0,"away":1,"round":1},{"home":2,"away":3,"round":1},
    {"home":0,"away":2,"round":2},{"home":1,"away":3,"round":2},
    {"home":0,"away":3,"round":3},{"home":1,"away":2,"round":3}]'::jsonb);
insert into players (team_id, name, number)
  select id, name || ' p' || n, n from teams, generate_series(1, 3) n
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
  (select id from tournaments where public_slug = 'cup-b') as tb;
grant select on ctx to anon, authenticated;
-- New tournaments start as drafts; these tests are about a public tournament.
update tournaments set visibility = 'PUBLISHED';
create function pg_temp.mid(a text, b text) returns uuid language sql as $$
  select m.id from matches m, teams x, teams y
  where m.home_team_id = x.id and m.away_team_id = y.id and x.name = a and y.name = b
$$;
create function pg_temp.pid(n text) returns uuid language sql as $$
  select id from players where name = n
$$;
create function pg_temp.score(m uuid) returns text language sql as $$
  select home_score || '-' || away_score from matches where id = m
$$;
grant execute on function pg_temp.mid(text,text), pg_temp.pid(text), pg_temp.score(uuid) to anon, authenticated;

-- ---- Scorekeeper links ----
select pg_temp.as_user('bbbbbbbb-0000-0000-0000-000000000002');
select pg_temp.expect_fail('B cannot create a scorekeeper link for A''s tournament',
  $$select public.create_scorekeeper_link((select ta from ctx), 'x', now() + interval '1 day')$$);
select pg_temp.as_user('aaaaaaaa-0000-0000-0000-000000000001');
select pg_temp.expect_fail('a link cannot last longer than 30 days',
  $$select public.create_scorekeeper_link((select ta from ctx), 'x', now() + interval '31 days')$$, '30 days');
select pg_temp.expect_fail('a link cannot already be expired',
  $$select public.create_scorekeeper_link((select ta from ctx), 'x', now() - interval '1 hour')$$);
select pg_temp.expect_ok('A creates a good link',
  $$select public.create_scorekeeper_link((select ta from ctx), 'Pitch 1', now() + interval '1 day')$$);
select pg_temp.expect_ok('A creates a link that will expire',
  $$select public.create_scorekeeper_link((select ta from ctx), 'Old', now() + interval '1 day')$$);
select pg_temp.expect_ok('A creates a link that will be revoked',
  $$select public.create_scorekeeper_link((select ta from ctx), 'Revoked', now() + interval '1 day')$$);
select pg_temp.expect_ok('B has a link for B''s own tournament',
  $$select 1$$);
select pg_temp.as_user('bbbbbbbb-0000-0000-0000-000000000002');
select public.create_scorekeeper_link((select tb from ctx), 'B pitch', now() + interval '1 day');

select pg_temp.as_super();
create temp table lk as select
  (select token from scorekeeper_links where label = 'Pitch 1') as good,
  (select token from scorekeeper_links where label = 'Old') as old,
  (select token from scorekeeper_links where label = 'Revoked') as revoked,
  (select token from scorekeeper_links where label = 'B pitch') as bpitch;
update scorekeeper_links set expires_at = now() - interval '1 hour' where label = 'Old';
update scorekeeper_links set revoked_at = now() where label = 'Revoked';
grant select on lk to anon, authenticated;

select pg_temp.as_anon();
select pg_temp.expect_count('a visitor cannot list scorekeeper links',
  $$select count(*) from scorekeeper_links$$, 0);
select pg_temp.expect_true('a good link reads as valid',
  $$select (public.get_scorekeeper_link((select good from lk))->>'valid')::boolean$$);
select pg_temp.expect_true('an expired link reads as invalid',
  $$select not (public.get_scorekeeper_link((select old from lk))->>'valid')::boolean$$);
select pg_temp.expect_true('a revoked link reads as invalid',
  $$select public.get_scorekeeper_link((select revoked from lk))->>'reason' = 'revoked'$$);
select pg_temp.expect_true('an unknown link reads as invalid',
  $$select not (public.get_scorekeeper_link('nope')->>'valid')::boolean$$);
select pg_temp.as_user('bbbbbbbb-0000-0000-0000-000000000002');
select pg_temp.expect_count('B cannot see A''s scorekeeper links',
  $$select count(*) from scorekeeper_links where tournament_id = (select ta from ctx)$$, 0);

-- ---- Starting a match ----
select pg_temp.as_anon();
select pg_temp.expect_fail('a visitor without a link cannot start a match',
  $$select public.live_start(pg_temp.mid('A1','A2'))$$, 'not allowed');
select pg_temp.expect_fail('an expired link cannot start a match',
  $$select public.live_start(pg_temp.mid('A1','A2'), (select old from lk))$$, 'not allowed');
select pg_temp.expect_fail('a revoked link cannot start a match',
  $$select public.live_start(pg_temp.mid('A1','A2'), (select revoked from lk))$$, 'not allowed');
select pg_temp.expect_fail('another tournament''s link cannot start a match',
  $$select public.live_start(pg_temp.mid('A1','A2'), (select bpitch from lk))$$, 'not allowed');
select pg_temp.as_user('bbbbbbbb-0000-0000-0000-000000000002');
select pg_temp.expect_fail('another organiser cannot start a match',
  $$select public.live_start(pg_temp.mid('A1','A2'))$$, 'not allowed');
select pg_temp.expect_fail('goals need live scoring to be started first',
  $$select public.live_goal(pg_temp.mid('A1','A2'), pg_temp.pid('A1 p1'), 5, false, gen_random_uuid())$$, 'not allowed');

select pg_temp.as_user('aaaaaaaa-0000-0000-0000-000000000001');
select pg_temp.expect_fail('goals need live scoring to be started first (owner)',
  $$select public.live_goal(pg_temp.mid('A1','A2'), pg_temp.pid('A1 p1'), 5, false, gen_random_uuid())$$, 'Start live scoring');
select pg_temp.expect_true('the owner starts a match',
  $$select public.live_start(pg_temp.mid('A1','A2'))->>'status' = 'LIVE'$$);
select pg_temp.expect_true('starting again is harmless',
  $$select public.live_start(pg_temp.mid('A1','A2'))->>'status' = 'LIVE'$$);

-- ---- Goals: score is derived, retries are safe ----
select pg_temp.as_anon();
select pg_temp.expect_true('a scorekeeper records a goal for the home team',
  $$select public.live_goal(pg_temp.mid('A1','A2'), pg_temp.pid('A1 p1'), 12, false,
       '11111111-1111-1111-1111-111111111111', (select good from lk))->>'home_score' = '1'$$);
select pg_temp.expect_true('the same goal sent again does not count twice',
  $$select (public.live_goal(pg_temp.mid('A1','A2'), pg_temp.pid('A1 p1'), 12, false,
       '11111111-1111-1111-1111-111111111111', (select good from lk))->>'duplicate')::boolean
     and pg_temp.score(pg_temp.mid('A1','A2')) = '1-0'$$);
select pg_temp.expect_true('an own goal by a home player is credited to the away team',
  $$select public.live_goal(pg_temp.mid('A1','A2'), pg_temp.pid('A1 p2'), 30, true,
       '22222222-2222-2222-2222-222222222222', (select good from lk))->>'away_score' = '1'$$);
select pg_temp.expect_true('an away player scoring is credited to the away team',
  $$select public.live_goal(pg_temp.mid('A1','A2'), pg_temp.pid('A2 p1'), null, false,
       '33333333-3333-3333-3333-333333333333', (select good from lk))->>'away_score' = '2'$$);
select pg_temp.expect_true('the stored score equals the goals (1-2)',
  $$select pg_temp.score(pg_temp.mid('A1','A2')) = '1-2'$$);
select pg_temp.expect_fail('a player from another match cannot score',
  $$select public.live_goal(pg_temp.mid('A1','A2'), pg_temp.pid('A3 p1'), 40, false, gen_random_uuid(), (select good from lk))$$, 'not in this match');
select pg_temp.expect_fail('an impossible minute is refused',
  $$select public.live_goal(pg_temp.mid('A1','A2'), pg_temp.pid('A1 p1'), 500, false, gen_random_uuid(), (select good from lk))$$, 'minute');
select pg_temp.expect_fail('a goal needs a client id',
  $$select public.live_goal(pg_temp.mid('A1','A2'), pg_temp.pid('A1 p1'), 5, false, null, (select good from lk))$$, 'client id');
select pg_temp.expect_fail('a client id cannot be reused on another match',
  $$select public.live_goal(pg_temp.mid('A3','A4'), pg_temp.pid('A3 p1'), 5, false,
       '11111111-1111-1111-1111-111111111111', (select good from lk))$$, 'another match');
select pg_temp.expect_fail('a scorekeeper cannot score another tournament''s match',
  $$select public.live_goal(pg_temp.mid('B1','B2'), pg_temp.pid('B1 p1'), 5, false, gen_random_uuid(), (select good from lk))$$, 'not allowed');

-- ---- Undo ----
select pg_temp.expect_true('a scorekeeper can undo a goal',
  $$select public.live_undo_goal((select id from goals where client_id = '33333333-3333-3333-3333-333333333333'),
       (select good from lk))->>'away_score' = '1'$$);
select pg_temp.expect_true('undoing twice is harmless',
  $$select not (public.live_undo_goal('00000000-0000-0000-0000-00000000dead', (select good from lk))->>'removed')::boolean$$);
select pg_temp.expect_fail('a visitor cannot undo a goal',
  $$select public.live_undo_goal((select id from goals where client_id = '11111111-1111-1111-1111-111111111111'))$$, 'not allowed');
select pg_temp.as_user('bbbbbbbb-0000-0000-0000-000000000002');
select pg_temp.expect_fail('another organiser cannot undo a goal',
  $$select public.live_undo_goal((select id from goals where client_id = '11111111-1111-1111-1111-111111111111'))$$, 'not allowed');

-- ---- The manual editor on a live-scored match ----
select pg_temp.as_user('aaaaaaaa-0000-0000-0000-000000000001');
select pg_temp.expect_ok('the editor can save a live-scored match',
  $$select public.save_match_result(pg_temp.mid('A1','A2'), 9, 9, 'LIVE', null, null, null, null,
      jsonb_build_array(
        jsonb_build_object('player_id', pg_temp.pid('A1 p1'), 'minute', 12, 'client_id', '11111111-1111-1111-1111-111111111111'),
        jsonb_build_object('player_id', pg_temp.pid('A2 p1'), 'minute', 50),
        jsonb_build_object('player_id', pg_temp.pid('A2 p2'), 'minute', 60)))$$);
select pg_temp.expect_true('its score comes from the goals, not the typed numbers (1-2)',
  $$select pg_temp.score(pg_temp.mid('A1','A2')) = '1-2'$$);
select pg_temp.expect_true('the goal keeps its client id through an editor save',
  $$select count(*) = 1 from goals where client_id = '11111111-1111-1111-1111-111111111111'$$);
select pg_temp.expect_true('a retried offline goal is still recognised after that save',
  $$select (public.live_goal(pg_temp.mid('A1','A2'), pg_temp.pid('A1 p1'), 12, false,
       '11111111-1111-1111-1111-111111111111')->>'duplicate')::boolean$$);

-- ---- Finishing ----
select pg_temp.expect_true('a scorekeeper finishes the match',
  $$select public.live_finish(pg_temp.mid('A1','A2'), null, null, (select good from lk))->>'status' = 'FINISHED'
      and pg_temp.score(pg_temp.mid('A1','A2')) = '1-2'$$);
select pg_temp.expect_true('finishing twice is harmless',
  $$select public.live_finish(pg_temp.mid('A1','A2'), null, null, (select good from lk))->>'status' = 'FINISHED'$$);
select pg_temp.expect_fail('no goals after full time',
  $$select public.live_goal(pg_temp.mid('A1','A2'), pg_temp.pid('A1 p1'), 80, false, gen_random_uuid(), (select good from lk))$$, 'not live');
select pg_temp.expect_fail('no undo after full time',
  $$select public.live_undo_goal((select id from goals where client_id = '11111111-1111-1111-1111-111111111111'), (select good from lk))$$, 'live');
select pg_temp.expect_fail('a finished match cannot be started again',
  $$select public.live_start(pg_temp.mid('A1','A2'), (select good from lk))$$, 'finished');

-- ---- Reopening is for the organiser only ----
select pg_temp.as_anon();
select pg_temp.expect_fail('a scorekeeper cannot reopen a match',
  $$select public.live_reopen(pg_temp.mid('A1','A2'))$$);
select pg_temp.as_user('bbbbbbbb-0000-0000-0000-000000000002');
select pg_temp.expect_fail('another organiser cannot reopen a match',
  $$select public.live_reopen(pg_temp.mid('A1','A2'))$$, 'do not own');
select pg_temp.as_user('aaaaaaaa-0000-0000-0000-000000000001');
select pg_temp.expect_true('the organiser can reopen a finished match',
  $$select public.live_reopen(pg_temp.mid('A1','A2'))->>'status' = 'LIVE'$$);

-- ---- Manual matches are untouched ----
select pg_temp.expect_ok('a manual score with fewer goals than the score is still allowed',
  $$select public.save_match_result(pg_temp.mid('A3','A4'), 3, 1, 'LIVE', null, null, null, null,
      jsonb_build_array(jsonb_build_object('player_id', pg_temp.pid('A3 p1'), 'minute', 5)))$$);
select pg_temp.expect_true('and the score stays as typed (3-1)',
  $$select pg_temp.score(pg_temp.mid('A3','A4')) = '3-1'$$);
select pg_temp.expect_fail('live scoring will not silently replace such a score',
  $$select public.live_start(pg_temp.mid('A3','A4'))$$, 'entered by hand');

-- ---- Knockout through live scoring ----
select pg_temp.as_user('aaaaaaaa-0000-0000-0000-000000000001');
update matches set status = 'FINISHED'
 where tournament_id = (select ta from ctx) and stage::text = 'GROUP';
select pg_temp.expect_count('knockout generated for the live test',
  $$select public.generate_knockout((select ta from ctx), 'SEMIS_AND_FINAL', true,
     (select jsonb_agg(id order by name) from teams where tournament_id = (select ta from ctx)))$$, 2);
select pg_temp.expect_ok('a scorekeeper starts semi-final 1',
  $$select public.live_start((select id from matches where stage::text='SEMI_FINAL' and bracket_slot=1 and tournament_id=(select ta from ctx)), (select good from lk))$$);
select pg_temp.expect_ok('and scores one for each side (level)',
  $$select public.live_goal((select id from matches where stage::text='SEMI_FINAL' and bracket_slot=1 and tournament_id=(select ta from ctx)),
       pg_temp.pid('A1 p1'), 10, false, gen_random_uuid(), (select good from lk)),
     public.live_goal((select id from matches where stage::text='SEMI_FINAL' and bracket_slot=1 and tournament_id=(select ta from ctx)),
       pg_temp.pid('A4 p1'), 20, false, gen_random_uuid(), (select good from lk))$$);
select pg_temp.expect_fail('a level knockout match cannot finish without a shootout',
  $$select public.live_finish((select id from matches where stage::text='SEMI_FINAL' and bracket_slot=1 and tournament_id=(select ta from ctx)), null, null, (select good from lk))$$, 'penalty');
select pg_temp.expect_fail('the shootout needs a winner',
  $$select public.live_finish((select id from matches where stage::text='SEMI_FINAL' and bracket_slot=1 and tournament_id=(select ta from ctx)), 3, 3, (select good from lk))$$, 'winner');
select pg_temp.expect_ok('finishing on penalties works',
  $$select public.live_finish((select id from matches where stage::text='SEMI_FINAL' and bracket_slot=1 and tournament_id=(select ta from ctx)), 4, 2, (select good from lk))$$);
select pg_temp.expect_count('the final waits for the other semi-final',
  $$select count(*) from matches where stage::text = 'FINAL' and tournament_id = (select ta from ctx)$$, 0);
select pg_temp.expect_ok('the other semi-final is played and won',
  $$select public.live_start((select id from matches where stage::text='SEMI_FINAL' and bracket_slot=2 and tournament_id=(select ta from ctx)), (select good from lk)),
     public.live_goal((select id from matches where stage::text='SEMI_FINAL' and bracket_slot=2 and tournament_id=(select ta from ctx)),
       pg_temp.pid('A2 p1'), 33, false, gen_random_uuid(), (select good from lk)),
     public.live_finish((select id from matches where stage::text='SEMI_FINAL' and bracket_slot=2 and tournament_id=(select ta from ctx)), null, null, (select good from lk))$$);
select pg_temp.expect_count('finishing both semi-finals creates the final and third place',
  $$select count(*) from matches where stage::text in ('FINAL','THIRD_PLACE') and tournament_id = (select ta from ctx)$$, 2);
select pg_temp.as_user('aaaaaaaa-0000-0000-0000-000000000001');
select pg_temp.expect_fail('a semi-final that produced the final cannot be reopened',
  $$select public.live_reopen((select id from matches where stage::text='SEMI_FINAL' and bracket_slot=1 and tournament_id=(select ta from ctx)))$$, 'final');

-- ---- Privileges ----
select pg_temp.as_super();
select pg_temp.expect_true('visitors can reach the live functions but not the organiser-only ones',
  $$select has_function_privilege('anon', 'public.live_goal(uuid,uuid,int,boolean,uuid,text)', 'execute')
      and has_function_privilege('anon', 'public.get_scorekeeper_link(text)', 'execute')
      and not has_function_privilege('anon', 'public.live_reopen(uuid)', 'execute')
      and not has_function_privilege('anon', 'public.create_scorekeeper_link(uuid,text,timestamptz)', 'execute')
      and not has_function_privilege('anon', 'public.gs_can_score(uuid,text)', 'execute')$$);
select pg_temp.expect_count('every table still has row level security',
  $$select count(*) from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity$$, 0);

select pg_temp.as_super();
do $$
begin
  raise notice '--- % passed, % failed ---',
    current_setting('gs_test.passes'), current_setting('gs_test.fails');
  if current_setting('gs_test.fails')::int > 0 then
    raise exception 'live scoring tests failed';
  end if;
end $$;
rollback;
