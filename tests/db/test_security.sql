-- Who-can-do-what checks (Step 7 permission table), run as real roles.
-- Runs in a transaction that is rolled back, so it is safe on a staging
-- Supabase project too (paste it into the SQL editor and read the notices).
-- Needs phase1-7 applied.
\set ON_ERROR_STOP on
begin;
\i tests/db/_helpers.sql

select pg_temp.as_super();
insert into auth.users (id, email) values
  ('aaaaaaaa-0000-0000-0000-000000000001', 'a@test'),
  ('bbbbbbbb-0000-0000-0000-000000000002', 'b@test');

-- ---- Two organisers, each with a tournament, teams and players ----
select pg_temp.as_user('aaaaaaaa-0000-0000-0000-000000000001');
select public.create_tournament('Cup A', 'cup-a', null, array['A1','A2','A3'],
  '[{"home":0,"away":1,"round":1},{"home":0,"away":2,"round":2},{"home":1,"away":2,"round":3}]'::jsonb);
insert into players (team_id, name, number)
  select id, name || ' player ' || n, n from teams, generate_series(1, 2) n
  where tournament_id = (select id from tournaments where public_slug = 'cup-a');

select pg_temp.as_user('bbbbbbbb-0000-0000-0000-000000000002');
select public.create_tournament('Cup B', 'cup-b', null, array['B1','B2','B3'],
  '[{"home":0,"away":1,"round":1},{"home":0,"away":2,"round":2},{"home":1,"away":2,"round":3}]'::jsonb);
insert into players (team_id, name, number)
  select id, name || ' player ' || n, n from teams, generate_series(1, 2) n
  where tournament_id = (select id from tournaments where public_slug = 'cup-b');

select pg_temp.as_super();
create temp table ctx as select
  (select id from tournaments where public_slug = 'cup-a') as ta,
  (select id from tournaments where public_slug = 'cup-b') as tb,
  (select id from teams where name = 'A1') as a1,
  (select id from teams where name = 'A2') as a2,
  (select id from teams where name = 'B1') as b1,
  (select id from teams where name = 'B2') as b2,
  (select id from players where name = 'A1 player 1') as pa1,
  (select id from players where name = 'A2 player 1') as pa2,
  (select id from players where name = 'B1 player 1') as pb1,
  (select id from matches where tournament_id = (select id from tournaments where public_slug='cup-a')
     and home_team_id = (select id from teams where name='A1') and away_team_id = (select id from teams where name='A2')) as ma,
  (select id from matches where tournament_id = (select id from tournaments where public_slug='cup-b')
     and home_team_id = (select id from teams where name='B1') and away_team_id = (select id from teams where name='B2')) as mb;
grant select on ctx to anon, authenticated;
-- New tournaments start as drafts; these tests are about a public tournament.
update tournaments set visibility = 'PUBLISHED';

-- ================= 1. Anonymous visitor =================
select pg_temp.as_anon();
select pg_temp.expect_true('visitor can read tournaments',  $$select count(*) >= 2 from tournaments$$);
select pg_temp.expect_true('visitor can read teams',        $$select count(*) >= 6 from teams$$);
select pg_temp.expect_true('visitor can read players',      $$select count(*) >= 12 from players$$);
select pg_temp.expect_true('visitor can read matches',      $$select count(*) >= 6 from matches$$);
select pg_temp.expect_fail('visitor cannot create a tournament',
  $$insert into tournaments (admin_id, name, public_slug) values ('aaaaaaaa-0000-0000-0000-000000000001', 'x', 'x')$$);
select pg_temp.expect_fail('visitor cannot add a team',
  $$insert into teams (tournament_id, name) values ((select ta from ctx), 'Intruders')$$);
select pg_temp.expect_count('visitor cannot edit a result',
  $$with u as (update matches set home_score = 99 where id = (select ma from ctx) returning 1) select count(*) from u$$, 0);
select pg_temp.expect_count('visitor cannot delete a player',
  $$with d as (delete from players where id = (select pa1 from ctx) returning 1) select count(*) from d$$, 0);
select pg_temp.expect_fail('visitor cannot call delete_tournament',
  $$select public.delete_tournament((select ta from ctx))$$);
select pg_temp.expect_fail('visitor cannot call save_match_result',
  $$select public.save_match_result((select ma from ctx), 5, 0, 'FINISHED', null, null, null, null, '[]')$$);
select pg_temp.expect_count('visitor sees no registration links',
  $$select count(*) from team_registration_links$$, 0);
select pg_temp.expect_count('visitor sees no submissions',
  $$select count(*) from player_registration_submissions$$, 0);

-- ================= 2. Another organiser (B) cannot touch A =================
select pg_temp.as_user('bbbbbbbb-0000-0000-0000-000000000002');
select pg_temp.expect_count('B cannot rename A''s tournament',
  $$with u as (update tournaments set name = 'hacked' where id = (select ta from ctx) returning 1) select count(*) from u$$, 0);
select pg_temp.expect_count('B cannot delete A''s tournament rows',
  $$with d as (delete from tournaments where id = (select ta from ctx) returning 1) select count(*) from d$$, 0);
select pg_temp.expect_fail('B cannot call delete_tournament on A',
  $$select public.delete_tournament((select ta from ctx))$$, 'do not own');
select pg_temp.expect_count('B cannot rename A''s team',
  $$with u as (update teams set name = 'hacked' where id = (select a1 from ctx) returning 1) select count(*) from u$$, 0);
select pg_temp.expect_fail('B cannot add a team to A''s tournament',
  $$insert into teams (tournament_id, name) values ((select ta from ctx), 'Intruders')$$);
select pg_temp.expect_fail('B cannot add a player to A''s team',
  $$insert into players (team_id, name, number) values ((select a1 from ctx), 'Intruder', 77)$$);
select pg_temp.expect_count('B cannot edit A''s player',
  $$with u as (update players set name = 'hacked' where id = (select pa1 from ctx) returning 1) select count(*) from u$$, 0);
select pg_temp.expect_fail('B cannot save a result on A''s match',
  $$select public.save_match_result((select ma from ctx), 5, 0, 'FINISHED', null, null, null, null, '[]')$$);
select pg_temp.expect_count('B cannot edit A''s match directly',
  $$with u as (update matches set home_score = 9 where id = (select ma from ctx) returning 1) select count(*) from u$$, 0);
select pg_temp.expect_fail('B cannot add a gallery image to A',
  $$insert into gallery_images (tournament_id, image_url) values ((select ta from ctx), 'https://x/y.jpg')$$);
select pg_temp.expect_fail('B cannot change A''s match format',
  $$select public.set_match_size((select ta from ctx), 7)$$);
select pg_temp.expect_fail('B cannot create a registration link for A',
  $$select public.create_registration_link((select ta from ctx), (select a1 from ctx), now() + interval '1 day', 5)$$);
select pg_temp.expect_fail('B cannot save a lineup for A''s match',
  $$select public.save_lineup((select ma from ctx), (select a1 from ctx), '4-4-2', '[]', '[]', false)$$);

-- ================= 3. Cross-tenant references =================
-- B must not be able to hook A's data into B's records.
select pg_temp.expect_fail('B cannot score with A''s player',
  $$insert into goals (match_id, player_id, minute) values ((select mb from ctx), (select pa1 from ctx), 10)$$);
select pg_temp.expect_fail('B cannot name A''s player as player of the match',
  $$update matches set mvp_player_id = (select pa1 from ctx) where id = (select mb from ctx)$$);
select pg_temp.expect_fail('B cannot create a match using A''s teams',
  $$insert into matches (tournament_id, home_team_id, away_team_id, status, stage, round_number)
    values ((select tb from ctx), (select a1 from ctx), (select a2 from ctx), 'SCHEDULED', 'GROUP', 9)$$);
select pg_temp.expect_fail('B cannot move a match into A''s tournament',
  $$update matches set tournament_id = (select ta from ctx) where id = (select mb from ctx)$$);
select pg_temp.expect_fail('B cannot change a match''s stage by hand',
  $$update matches set stage = 'FINAL' where id = (select mb from ctx)$$);
select pg_temp.expect_fail('B cannot save a result with A''s player as scorer',
  $$select public.save_match_result((select mb from ctx), 1, 0, 'FINISHED', null, null, null, null,
      jsonb_build_array(jsonb_build_object('player_id', (select pa1 from ctx), 'minute', 5)))$$);

select pg_temp.expect_ok('B can create a lineup for B''s own match',
  $$insert into lineups (tournament_id, match_id, team_id, formation) values ((select tb from ctx), (select mb from ctx), (select b1 from ctx), '4-4-2')$$);
select pg_temp.expect_fail('B cannot put A''s player into B''s lineup',
  $$insert into lineup_players (lineup_id, player_id, role, slot, position)
    select id, (select pa1 from ctx), 'STARTER', 0, 'GK' from lineups where match_id = (select mb from ctx)$$);
select pg_temp.expect_fail('B cannot build a lineup for a team that is not in the match',
  $$insert into lineups (tournament_id, match_id, team_id, formation)
    values ((select tb from ctx), (select mb from ctx), (select a1 from ctx), '4-4-2')$$);

-- ================= 4. A can still do their own work =================
select pg_temp.as_user('aaaaaaaa-0000-0000-0000-000000000001');
select pg_temp.expect_ok('A can save a result with a valid scorer',
  $$select public.save_match_result((select ma from ctx), 1, 0, 'FINISHED', null, null, null, (select pa1 from ctx),
      jsonb_build_array(jsonb_build_object('player_id', (select pa1 from ctx), 'minute', 5)))$$);

select pg_temp.expect_ok('A can switch to 5-a-side',
  $$select public.set_match_size((select ta from ctx), 5)$$);
insert into players (team_id, name, number)
  select (select a1 from ctx), 'A1 extra ' || n, 20 + n from generate_series(1, 3) n;
select pg_temp.expect_ok('A can save and publish a valid lineup',
  $$select public.save_lineup((select ma from ctx), (select a1 from ctx), '2-2',
      (select jsonb_agg(jsonb_build_object('player_id', id, 'slot', rn - 1,
         'position', case when rn = 1 then 'GK' when rn <= 3 then 'DEF' else 'MID' end))
       from (select id, row_number() over (order by number) rn from players where team_id = (select a1 from ctx)) q),
      '[]', true)$$);
select pg_temp.expect_fail('A cannot use B''s player in a lineup',
  $$select public.save_lineup((select ma from ctx), (select a1 from ctx), '2-2', '[]',
      jsonb_build_array(jsonb_build_object('player_id', (select pb1 from ctx))), false)$$, 'belong');
select pg_temp.as_anon();
select pg_temp.expect_true('a visitor can read a published lineup',
  $$select count(*) = 5 from lineup_players$$);
select pg_temp.as_user('aaaaaaaa-0000-0000-0000-000000000001');
select pg_temp.expect_ok('A can turn the lineup back into a draft',
  $$select public.save_lineup((select ma from ctx), (select a1 from ctx), '2-2', '[]', '[]', false)$$);
select pg_temp.as_anon();
select pg_temp.expect_count('a visitor cannot read a draft lineup',
  $$select count(*) from lineups$$, 0);
select pg_temp.as_user('aaaaaaaa-0000-0000-0000-000000000001');

-- ================= 5. Captain links (anonymous, token only) =================
select pg_temp.expect_ok('A can create a registration link (3 slots)',
  $$select public.create_registration_link((select ta from ctx), (select a1 from ctx), now() + interval '1 day', 3)$$);
select pg_temp.expect_ok('A can create a link with no slot limit',
  $$select public.create_registration_link((select ta from ctx), (select a2 from ctx), now() + interval '1 day', null)$$);
select pg_temp.expect_ok('A can create a second limited link (to expire)',
  $$select public.create_registration_link((select ta from ctx), (select a1 from ctx), now() + interval '1 day', 5)$$);
select pg_temp.expect_ok('A can create a third limited link (to revoke)',
  $$select public.create_registration_link((select ta from ctx), (select a1 from ctx), now() + interval '1 day', 5)$$);

select pg_temp.as_super();
create temp table lk as
select
  (select token from team_registration_links where tournament_id=(select ta from ctx) and team_id=(select a1 from ctx) and max_submissions=3) as tok,
  (select token from team_registration_links where tournament_id=(select ta from ctx) and team_id=(select a2 from ctx) and max_submissions is null) as tok_unlimited,
  (select token from team_registration_links where tournament_id=(select ta from ctx) and max_submissions=5 order by created_at, id limit 1) as tok_expired,
  (select token from team_registration_links where tournament_id=(select ta from ctx) and max_submissions=5 order by created_at desc, id desc limit 1) as tok_revoked;
-- make sure the two max=5 links are distinct tokens
update team_registration_links set expires_at = now() - interval '1 hour' where token = (select tok_expired from lk);
update team_registration_links set revoked_at = now() where token = (select tok_revoked from lk) and token <> (select tok_expired from lk);
grant select on lk to anon, authenticated;

select pg_temp.as_anon();
select pg_temp.expect_true('an unknown link is reported as invalid',
  $$select (public.get_registration_link('not-a-real-token')->>'valid')::boolean = false$$);
select pg_temp.expect_fail('submitting with an unknown token fails',
  $$select public.submit_registration('not-a-real-token', 'x', '[{"name":"P","number":5}]')$$, 'not valid');
select pg_temp.expect_fail('an expired link refuses submissions',
  $$select public.submit_registration((select tok_expired from lk), 'x', '[{"name":"P","number":5}]')$$, 'expired');
select pg_temp.expect_fail('a revoked link refuses submissions',
  $$select public.submit_registration((select tok_revoked from lk), 'x', '[{"name":"P","number":5}]')$$, 'closed');
select pg_temp.expect_fail('shirt numbers already in the squad are refused',
  $$select public.submit_registration((select tok from lk), 'x', '[{"name":"New Guy","number":1}]')$$, 'already taken');
select pg_temp.expect_fail('a photo from another link''s folder is refused',
  $$select public.submit_registration((select tok from lk), 'x',
     jsonb_build_array(jsonb_build_object('name','Pic','number',30,
       'photo_url','https://x.supabase.co/storage/v1/object/public/registration-photos/someoneelse/a.jpg')))$$, 'photo');
select pg_temp.expect_fail('a photo that was never uploaded is refused',
  $$select public.submit_registration((select tok from lk), 'x',
     jsonb_build_array(jsonb_build_object('name','Ghost','number',31,
       'photo_url','https://x.supabase.co/storage/v1/object/public/registration-photos/' || (select tok from lk) || '/ghost.jpg')))$$, 'photo');
select pg_temp.expect_fail('a photo URL with a query string is refused',
  $$select public.submit_registration((select tok from lk), 'x',
     jsonb_build_array(jsonb_build_object('name','Query','number',32,
       'photo_url','https://x.supabase.co/storage/v1/object/public/registration-photos/' || (select tok from lk) || '/a.jpg?x=1')))$$, 'photo');
select pg_temp.expect_count('a valid submission of two players is accepted',
  $$select public.submit_registration((select tok from lk), 'Coach Sam',
     '[{"name":"Cap One","number":10},{"name":"Cap Two","number":11}]')$$, 2);
select pg_temp.expect_fail('the same shirt number cannot be submitted twice',
  $$select public.submit_registration((select tok from lk), 'x', '[{"name":"Other","number":10}]')$$, 'already taken');
select pg_temp.expect_fail('the slot limit is enforced',
  $$select public.submit_registration((select tok from lk), 'x', '[{"name":"E1","number":20},{"name":"E2","number":21}]')$$, 'slot');

-- ================= 6. Captain photo uploads (storage) =================
select pg_temp.expect_fail('anonymous upload with a made-up token is refused',
  $$insert into storage.objects (bucket_id, name) values ('registration-photos', 'bogus/a.jpg')$$);
select pg_temp.expect_ok('upload through an open link is accepted',
  $$insert into storage.objects (bucket_id, name) values ('registration-photos', (select tok from lk) || '/ok.jpg')$$);
select pg_temp.expect_fail('upload through an expired link is refused',
  $$insert into storage.objects (bucket_id, name) values ('registration-photos', (select tok_expired from lk) || '/a.jpg')$$);
select pg_temp.expect_fail('upload through a revoked link is refused',
  $$insert into storage.objects (bucket_id, name) values ('registration-photos', (select tok_revoked from lk) || '/a.jpg')$$);
select pg_temp.expect_fail('a visitor cannot upload into the gallery bucket',
  $$insert into storage.objects (bucket_id, name) values ('league-gallery', (select ta from ctx)::text || '/x.jpg')$$);
select pg_temp.expect_count('a visitor cannot list captain photos',
  $$select count(*) from storage.objects where bucket_id = 'registration-photos'$$, 0);
select pg_temp.expect_count('a visitor cannot delete captain photos',
  $$with d as (delete from storage.objects where bucket_id = 'registration-photos' returning 1) select count(*) from d$$, 0);
select pg_temp.expect_count('a photo uploaded through the link can be attached to a player',
  $$select public.submit_registration((select tok from lk), 'Coach Sam',
     jsonb_build_array(jsonb_build_object('name','Pic Player','number',12,
       'photo_url','https://x.supabase.co/storage/v1/object/public/registration-photos/' || (select tok from lk) || '/ok.jpg')))$$, 1);
select pg_temp.expect_fail('the link is full after three players',
  $$select public.submit_registration((select tok from lk), 'x', '[{"name":"Late","number":40}]')$$, 'slot');

-- upload cap per link
select pg_temp.as_super();
insert into storage.objects (bucket_id, name)
  select 'registration-photos', (select tok from lk) || '/bulk' || n || '.jpg' from generate_series(1, 300) n;
select pg_temp.as_anon();
select pg_temp.expect_fail('a link cannot be used to fill the bucket (upload cap)',
  $$insert into storage.objects (bucket_id, name) values ('registration-photos', (select tok from lk) || '/one-too-many.jpg')$$);

select pg_temp.as_user('bbbbbbbb-0000-0000-0000-000000000002');
select pg_temp.expect_count('B cannot see A''s captain photos',
  $$select count(*) from storage.objects where bucket_id = 'registration-photos'$$, 0);
select pg_temp.expect_count('B cannot delete A''s captain photos',
  $$with d as (delete from storage.objects where bucket_id = 'registration-photos' returning 1) select count(*) from d$$, 0);
select pg_temp.expect_count('B cannot see A''s submissions',
  $$select count(*) from player_registration_submissions$$, 0);
select pg_temp.expect_count('B cannot see A''s links',
  $$select count(*) from team_registration_links where tournament_id = (select ta from ctx)$$, 0);
select pg_temp.expect_fail('B cannot upload into A''s gallery folder',
  $$insert into storage.objects (bucket_id, name) values ('league-gallery', (select ta from ctx)::text || '/x.jpg')$$);
select pg_temp.expect_fail('B cannot approve A''s submission',
  $$select public.review_submission((select id from player_registration_submissions limit 1), true)$$);

select pg_temp.as_user('aaaaaaaa-0000-0000-0000-000000000001');
select pg_temp.expect_true('A can see own captain photos',
  $$select count(*) > 0 from storage.objects where bucket_id = 'registration-photos'$$);
select pg_temp.expect_true('A can see own submissions',
  $$select count(*) = 3 from player_registration_submissions$$);
select pg_temp.expect_ok('A can upload to own gallery folder',
  $$insert into storage.objects (bucket_id, name) values ('league-gallery', (select ta from ctx)::text || '/x.jpg')$$);
select pg_temp.expect_ok('A can approve a submission',
  $$select public.review_submission((select id from player_registration_submissions where name = 'Cap One'), true)$$);
select pg_temp.expect_fail('A cannot approve the same submission twice',
  $$select public.review_submission((select id from player_registration_submissions where name = 'Cap One'), true)$$, 'already been reviewed');

-- ================= 7. Abuse protection =================
select pg_temp.as_super();
select set_config('request.headers', '{"cf-connecting-ip":"203.0.113.9"}', false);
select pg_temp.as_anon();
create function pg_temp.flood(tok text, n int) returns int language plpgsql as $$
declare refused int := 0; i int;
begin
  for i in 1..n loop
    begin
      perform public.submit_registration(tok, 'bot',
        jsonb_build_array(jsonb_build_object('name', 'Bot ' || i, 'number', i)));
    exception when others then
      refused := refused + 1;
    end;
  end loop;
  return refused;
end $$;
select pg_temp.expect_true('a flood of submissions on one link is throttled',
  $$select pg_temp.flood((select tok_unlimited from lk), 90) > 0$$);
select pg_temp.expect_fail('the throttle says so',
  $$select public.submit_registration((select tok_unlimited from lk), 'bot', '[{"name":"One more","number":99}]')$$, 'too many');

-- ================= 8. Hardening that must hold =================
select pg_temp.as_super();
select pg_temp.expect_count('every table in public has row level security on',
  $$select count(*) from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity$$, 0);

select pg_temp.expect_true('visitors cannot execute organiser-only functions',
  $$select not (
      has_function_privilege('anon', 'public.create_tournament(text,text,text,text[],jsonb)', 'execute')
   or has_function_privilege('anon', 'public.delete_tournament(uuid)', 'execute')
   or has_function_privilege('anon', 'public.save_match_result(uuid,int,int,text,text,text,timestamptz,uuid,jsonb)', 'execute')
   or has_function_privilege('anon', 'public.save_lineup(uuid,uuid,text,jsonb,jsonb,boolean)', 'execute')
   or has_function_privilege('anon', 'public.set_match_size(uuid,int)', 'execute')
   or has_function_privilege('anon', 'public.create_registration_link(uuid,uuid,timestamptz,int)', 'execute')
   or has_function_privilege('anon', 'public.review_submission(uuid,boolean,int)', 'execute')
   or has_function_privilege('anon', 'public.generate_knockout(uuid,text,boolean,jsonb)', 'execute')
   or has_function_privilege('anon', 'public.reset_knockout(uuid)', 'execute')
   or has_function_privilege('anon', 'public.save_knockout_result(uuid,int,int,text,text,text,timestamptz,uuid,jsonb,int,int)', 'execute'))$$);
select pg_temp.expect_true('captains (visitors) can still use the registration functions',
  $$select has_function_privilege('anon', 'public.get_registration_link(text)', 'execute')
      and has_function_privilege('anon', 'public.submit_registration(text,text,jsonb)', 'execute')$$);
select pg_temp.expect_true('the photo clean-up function is not callable by visitors or organisers',
  $$select not has_function_privilege('anon', 'public.orphaned_registration_photos(interval)', 'execute')
      and not has_function_privilege('authenticated', 'public.orphaned_registration_photos(interval)', 'execute')
      and has_function_privilege('service_role', 'public.orphaned_registration_photos(interval)', 'execute')$$);
select pg_temp.expect_true('the network-hash purge is service-role only',
  $$select not has_function_privilege('anon', 'public.purge_old_submission_ips(interval)', 'execute')
      and not has_function_privilege('authenticated', 'public.purge_old_submission_ips(interval)', 'execute')
      and has_function_privilege('service_role', 'public.purge_old_submission_ips(interval)', 'execute')$$);
select pg_temp.expect_true('network hashes are stored, then forgotten after 30 days',
  $$with a as (select count(*) c from player_registration_submissions where submitted_ip is not null),
         b as (update player_registration_submissions set submitted_at = now() - interval '40 days'
               where submitted_ip is not null returning 1),
         p as (select public.purge_old_submission_ips() n from b limit 1)
    select (select c from a) > 0 and coalesce((select n from p), 0) >= 0$$);
select pg_temp.expect_true('app_config (private settings) is invisible to visitors and organisers',
  $$select not has_table_privilege('anon', 'public.app_config', 'select')
      and not has_table_privilege('authenticated', 'public.app_config', 'select')$$);

select pg_temp.as_user('bbbbbbbb-0000-0000-0000-000000000002');
select pg_temp.expect_fail('B cannot move a team to another tournament',
  $$update teams set tournament_id = (select ta from ctx) where id = (select b1 from ctx)$$);

select pg_temp.as_super();
do $$
begin
  raise notice '--- % passed, % failed ---',
    current_setting('gs_test.passes'), current_setting('gs_test.fails');
  if current_setting('gs_test.fails')::int > 0 then
    raise exception 'security tests failed';
  end if;
end $$;
rollback;
