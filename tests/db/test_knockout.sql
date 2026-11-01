-- Knockout stage rules (phase6). Runs in a transaction that is rolled back.
\set ON_ERROR_STOP on
begin;
\i tests/db/_helpers.sql

select pg_temp.as_super();
insert into auth.users (id, email) values
  ('aaaaaaaa-0000-0000-0000-000000000001', 'a@test'),
  ('bbbbbbbb-0000-0000-0000-000000000002', 'b@test');

-- ---- Organiser A creates a 4-team round robin ----
select pg_temp.as_user('aaaaaaaa-0000-0000-0000-000000000001');

select public.create_tournament(
  'Cup A', 'cup-a', 'Main Grounds',
  array['T1','T2','T3','T4'],
  '[{"home":0,"away":1,"round":1},{"home":2,"away":3,"round":1},
    {"home":0,"away":2,"round":2},{"home":1,"away":3,"round":2},
    {"home":0,"away":3,"round":3},{"home":1,"away":2,"round":3}]'::jsonb);

select pg_temp.as_super();
create temp table ctx as
select
  (select id from tournaments where public_slug = 'cup-a') as tid,
  (select id from teams where name = 'T1' and tournament_id = (select id from tournaments where public_slug='cup-a')) as t1,
  (select id from teams where name = 'T2' and tournament_id = (select id from tournaments where public_slug='cup-a')) as t2,
  (select id from teams where name = 'T3' and tournament_id = (select id from tournaments where public_slug='cup-a')) as t3,
  (select id from teams where name = 'T4' and tournament_id = (select id from tournaments where public_slug='cup-a')) as t4;
grant select on ctx to authenticated, anon;
-- New tournaments start as drafts; these tests are about a public tournament.
update tournaments set visibility = 'PUBLISHED';

create function pg_temp.mid(a text, b text) returns uuid language sql as $$
  select m.id from matches m, teams ta, teams tb
  where m.home_team_id = ta.id and m.away_team_id = tb.id
    and ta.name = a and tb.name = b
    and m.tournament_id = (select tid from ctx)
$$;
create function pg_temp.tid(n text) returns uuid language sql as $$
  select id from teams where name = n and tournament_id = (select tid from ctx)
$$;
grant execute on function pg_temp.mid(text,text), pg_temp.tid(text) to authenticated, anon;

-- ---- Before the group stage is finished ----
select pg_temp.as_user('aaaaaaaa-0000-0000-0000-000000000001');
select pg_temp.expect_fail('cannot generate while group matches are unfinished',
  $$select public.generate_knockout((select tid from ctx), 'SEMIS_AND_FINAL', true,
      jsonb_build_array(pg_temp.tid('T1'), pg_temp.tid('T3'), pg_temp.tid('T2'), pg_temp.tid('T4')))$$,
  'Finish every group match');

-- ---- Play the group stage (T1 9pts, T3 4, T2 2, T4 1) ----
select public.save_match_result(pg_temp.mid('T1','T2'), 3, 0, 'FINISHED', null, null, null, null, '[]');
select public.save_match_result(pg_temp.mid('T3','T4'), 1, 0, 'FINISHED', null, null, null, null, '[]');
select public.save_match_result(pg_temp.mid('T1','T3'), 2, 0, 'FINISHED', null, null, null, null, '[]');
select public.save_match_result(pg_temp.mid('T2','T4'), 1, 1, 'FINISHED', null, null, null, null, '[]');
select public.save_match_result(pg_temp.mid('T1','T4'), 1, 0, 'FINISHED', null, null, null, null, '[]');
select public.save_match_result(pg_temp.mid('T2','T3'), 0, 0, 'FINISHED', null, null, null, null, '[]');

-- ---- Who may generate, and what is validated ----
select pg_temp.as_user('bbbbbbbb-0000-0000-0000-000000000002');
select pg_temp.expect_fail('another organiser cannot generate A''s bracket',
  $$select public.generate_knockout((select tid from ctx), 'FINAL_ONLY', false,
      jsonb_build_array(pg_temp.tid('T1'), pg_temp.tid('T3')))$$,
  'do not own');

select pg_temp.as_anon();
select pg_temp.expect_fail('a visitor cannot generate a bracket',
  $$select public.generate_knockout((select tid from ctx), 'FINAL_ONLY', false,
      jsonb_build_array(pg_temp.tid('T1'), pg_temp.tid('T3')))$$);

select pg_temp.as_user('aaaaaaaa-0000-0000-0000-000000000001');
select pg_temp.expect_fail('wrong number of seeds is refused',
  $$select public.generate_knockout((select tid from ctx), 'SEMIS_AND_FINAL', true,
      jsonb_build_array(pg_temp.tid('T1'), pg_temp.tid('T3')))$$, 'exactly 4');
select pg_temp.expect_fail('a team twice in the seeding is refused',
  $$select public.generate_knockout((select tid from ctx), 'FINAL_ONLY', false,
      jsonb_build_array(pg_temp.tid('T1'), pg_temp.tid('T1')))$$, 'twice');
select pg_temp.expect_fail('an unknown format is refused',
  $$select public.generate_knockout((select tid from ctx), 'DOUBLE_ELIM', false,
      jsonb_build_array(pg_temp.tid('T1'), pg_temp.tid('T3')))$$);
select pg_temp.expect_fail('a team from outside the tournament is refused',
  $$select public.generate_knockout((select tid from ctx), 'FINAL_ONLY', false,
      jsonb_build_array(pg_temp.tid('T1'), gen_random_uuid()))$$, 'belong');

-- ---- Generate semi-finals + final + third place ----
select pg_temp.expect_count('generate creates two semi-finals',
  $$select public.generate_knockout((select tid from ctx), 'SEMIS_AND_FINAL', true,
      jsonb_build_array(pg_temp.tid('T1'), pg_temp.tid('T3'), pg_temp.tid('T2'), pg_temp.tid('T4')))$$, 2);
select pg_temp.expect_count('semi-finals are 1st v 4th and 2nd v 3rd',
  $$select count(*) from matches m
    where m.stage::text = 'SEMI_FINAL' and m.tournament_id = (select tid from ctx)
      and ((m.bracket_slot = 1 and m.home_team_id = pg_temp.tid('T1') and m.away_team_id = pg_temp.tid('T4'))
        or (m.bracket_slot = 2 and m.home_team_id = pg_temp.tid('T3') and m.away_team_id = pg_temp.tid('T2')))$$, 2);
select pg_temp.expect_count('semi-finals come after the last group round',
  $$select count(*) from matches where stage::text = 'SEMI_FINAL' and round_number = 4
    and tournament_id = (select tid from ctx)$$, 2);
select pg_temp.expect_fail('cannot generate twice',
  $$select public.generate_knockout((select tid from ctx), 'FINAL_ONLY', false,
      jsonb_build_array(pg_temp.tid('T1'), pg_temp.tid('T3')))$$, 'already been generated');
select pg_temp.expect_count('final does not exist yet',
  $$select count(*) from matches where stage::text = 'FINAL' and tournament_id = (select tid from ctx)$$, 0);

-- ---- Semi-final results ----
select pg_temp.expect_fail('group matches cannot be saved as knockout',
  $$select public.save_knockout_result(pg_temp.mid('T1','T2'), 1, 0, 'FINISHED', null, null, null, null, '[]')$$,
  'save_match_result');

select pg_temp.expect_fail('the group RPC refuses knockout matches (no bypass of the shootout rule)',
  $$select public.save_match_result(
      (select id from matches where stage::text='SEMI_FINAL' and bracket_slot=1 and tournament_id=(select tid from ctx)),
      1, 1, 'FINISHED', null, null, null, null, '[]')$$, 'save_knockout_result');
select pg_temp.expect_fail('a match''s stage cannot be rewritten by hand',
  $$update matches set stage = 'GROUP'
     where id = (select id from matches where stage::text='SEMI_FINAL' and bracket_slot=1 and tournament_id=(select tid from ctx))$$,
  'cannot change stage');
select pg_temp.expect_fail('a level semi-final needs a shootout',
  $$select public.save_knockout_result(
      (select id from matches where stage::text='SEMI_FINAL' and bracket_slot=1 and tournament_id=(select tid from ctx)),
      1, 1, 'FINISHED', null, null, null, null, '[]')$$, 'penalty');
select pg_temp.expect_fail('a shootout cannot end level',
  $$select public.save_knockout_result(
      (select id from matches where stage::text='SEMI_FINAL' and bracket_slot=1 and tournament_id=(select tid from ctx)),
      1, 1, 'FINISHED', null, null, null, null, '[]', 3, 3)$$, 'winner');
select pg_temp.expect_ok('level semi-final with a shootout is accepted',
  $$select public.save_knockout_result(
      (select id from matches where stage::text='SEMI_FINAL' and bracket_slot=1 and tournament_id=(select tid from ctx)),
      1, 1, 'FINISHED', null, null, null, null, '[]', 5, 4)$$);
select pg_temp.expect_count('final waits for BOTH semi-finals',
  $$select count(*) from matches where stage::text in ('FINAL','THIRD_PLACE') and tournament_id = (select tid from ctx)$$, 0);

select pg_temp.expect_ok('second semi-final finishes',
  $$select public.save_knockout_result(
      (select id from matches where stage::text='SEMI_FINAL' and bracket_slot=2 and tournament_id=(select tid from ctx)),
      0, 2, 'FINISHED', null, null, null, null, '[]')$$);
select pg_temp.expect_count('final is created: shootout winner v normal-time winner',
  $$select count(*) from matches where stage::text = 'FINAL' and tournament_id = (select tid from ctx)
      and home_team_id = pg_temp.tid('T1') and away_team_id = pg_temp.tid('T2')$$, 1);
select pg_temp.expect_count('third-place match is created with the losers',
  $$select count(*) from matches where stage::text = 'THIRD_PLACE' and tournament_id = (select tid from ctx)
      and home_team_id = pg_temp.tid('T4') and away_team_id = pg_temp.tid('T3')$$, 1);
select pg_temp.expect_count('final and third place are the round after the semi-finals',
  $$select count(*) from matches where stage::text in ('FINAL','THIRD_PLACE') and round_number = 5
      and tournament_id = (select tid from ctx)$$, 2);

-- ---- Correcting a semi-final before the final starts ----
select pg_temp.expect_ok('a semi-final score can be corrected',
  $$select public.save_knockout_result(
      (select id from matches where stage::text='SEMI_FINAL' and bracket_slot=2 and tournament_id=(select tid from ctx)),
      3, 1, 'FINISHED', null, null, null, null, '[]')$$);
select pg_temp.expect_count('the final follows the correction',
  $$select count(*) from matches where stage::text = 'FINAL' and tournament_id = (select tid from ctx)
      and home_team_id = pg_temp.tid('T1') and away_team_id = pg_temp.tid('T3')$$, 1);
select pg_temp.expect_count('third place follows the correction',
  $$select count(*) from matches where stage::text = 'THIRD_PLACE' and tournament_id = (select tid from ctx)
      and home_team_id = pg_temp.tid('T4') and away_team_id = pg_temp.tid('T2')$$, 1);
select pg_temp.expect_fail('a semi-final cannot be reopened once the final exists',
  $$select public.save_knockout_result(
      (select id from matches where stage::text='SEMI_FINAL' and bracket_slot=2 and tournament_id=(select tid from ctx)),
      3, 1, 'LIVE', null, null, null, null, '[]')$$, 'reopening');

-- ---- Group table ignores knockout results (rule 8) ----
select pg_temp.expect_count('group matches are still exactly the six played',
  $$select count(*) from matches where stage::text = 'GROUP' and status::text = 'FINISHED'
      and tournament_id = (select tid from ctx)$$, 6);

-- ---- Other organisers cannot touch results ----
select pg_temp.as_user('bbbbbbbb-0000-0000-0000-000000000002');
select pg_temp.expect_fail('another organiser cannot save a knockout result',
  $$select public.save_knockout_result(
      (select id from matches where stage::text='FINAL' and tournament_id=(select tid from ctx)),
      9, 0, 'FINISHED', null, null, null, null, '[]')$$);
select pg_temp.expect_fail('another organiser cannot reset the bracket',
  $$select public.reset_knockout((select tid from ctx))$$, 'do not own');

-- ---- The final starts: everything feeding it locks (rule 7) ----
select pg_temp.as_user('aaaaaaaa-0000-0000-0000-000000000001');
select pg_temp.expect_ok('the final kicks off',
  $$select public.save_knockout_result(
      (select id from matches where stage::text='FINAL' and tournament_id=(select tid from ctx)),
      0, 0, 'LIVE', null, null, null, null, '[]')$$);
select pg_temp.expect_fail('semi-finals are locked once the final has started',
  $$select public.save_knockout_result(
      (select id from matches where stage::text='SEMI_FINAL' and bracket_slot=1 and tournament_id=(select tid from ctx)),
      2, 0, 'FINISHED', null, null, null, null, '[]')$$, 'already started');
select pg_temp.expect_fail('the bracket cannot be reset after kickoff',
  $$select public.reset_knockout((select tid from ctx))$$, 'already started');
select pg_temp.expect_ok('the final finishes on penalties',
  $$select public.save_knockout_result(
      (select id from matches where stage::text='FINAL' and tournament_id=(select tid from ctx)),
      2, 2, 'FINISHED', null, null, null, null, '[]', 3, 4)$$);
select pg_temp.expect_true('penalty winner is the away side',
  $$select public.gs_match_winner(m) = m.away_team_id from matches m
     where m.stage::text='FINAL' and m.tournament_id=(select tid from ctx)$$);
select pg_temp.expect_count('penalties are cleared when the score is no longer level',
  $$with s as (select public.save_knockout_result(
      (select id from matches where stage::text='THIRD_PLACE' and tournament_id=(select tid from ctx)),
      1, 0, 'FINISHED', null, null, null, null, '[]', 5, 1))
    select count(*) from matches m, s where m.stage::text='THIRD_PLACE'
      and m.tournament_id=(select tid from ctx) and m.home_penalties is null$$, 1);

-- ---- Reset works while nothing has started; final-only works ----
select pg_temp.as_user('aaaaaaaa-0000-0000-0000-000000000001');
select public.create_tournament('Cup C', 'cup-c', null, array['X','Y','Z'],
  '[{"home":0,"away":1,"round":1},{"home":0,"away":2,"round":2},{"home":1,"away":2,"round":3}]'::jsonb);
select pg_temp.as_super();
create temp table ctx2 as select
  (select id from tournaments where public_slug='cup-c') as tid;
grant select on ctx2 to authenticated;
select pg_temp.as_user('aaaaaaaa-0000-0000-0000-000000000001');
update matches set status = 'FINISHED' where tournament_id = (select tid from ctx2);
select pg_temp.expect_count('final-only creates one match',
  $$select public.generate_knockout((select tid from ctx2), 'FINAL_ONLY', true,
     (select jsonb_agg(id order by name) from teams where tournament_id=(select tid from ctx2) and name in ('X','Y')))$$, 1);
select pg_temp.expect_count('final-only never adds a third-place match',
  $$select count(*) from matches where stage::text in ('FINAL') and tournament_id=(select tid from ctx2)$$, 1);
select pg_temp.expect_ok('an unstarted bracket can be reset',
  $$select public.reset_knockout((select tid from ctx2))$$);
select pg_temp.expect_count('reset removes only knockout matches',
  $$select count(*) from matches where tournament_id=(select tid from ctx2) and stage::text <> 'GROUP'$$, 0);
select pg_temp.expect_count('reset keeps the group matches',
  $$select count(*) from matches where tournament_id=(select tid from ctx2) and stage::text = 'GROUP'$$, 3);

-- ---- Delete a tournament that has a bracket ----
select pg_temp.expect_ok('a tournament with a knockout stage can be deleted',
  $$select public.delete_tournament((select tid from ctx))$$);

select pg_temp.as_super();
do $$
begin
  raise notice '--- % passed, % failed ---',
    current_setting('gs_test.passes'), current_setting('gs_test.fails');
  if current_setting('gs_test.fails')::int > 0 then
    raise exception 'knockout tests failed';
  end if;
end $$;
rollback;
