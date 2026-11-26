-- Opt-in listing on /explore (phase10). Rolled back at the end.
\set ON_ERROR_STOP on
begin;
\i tests/db/_helpers.sql

select pg_temp.as_super();
insert into auth.users (id, email) values
  ('aaaaaaaa-0000-0000-0000-000000000001', 'a@test'),
  ('bbbbbbbb-0000-0000-0000-000000000002', 'b@test');

select pg_temp.as_user('aaaaaaaa-0000-0000-0000-000000000001');
select public.create_tournament('Cup A', 'cup-a', null, array['A1','A2','A3'],
  '[{"home":0,"away":1,"round":1},{"home":0,"away":2,"round":2},{"home":1,"away":2,"round":3}]'::jsonb);
select public.create_tournament('Cup A2', 'cup-a2', null, array['X1','X2','X3'],
  '[{"home":0,"away":1,"round":1},{"home":0,"away":2,"round":2},{"home":1,"away":2,"round":3}]'::jsonb);

select pg_temp.as_user('bbbbbbbb-0000-0000-0000-000000000002');
select public.create_tournament('Cup B', 'cup-b', null, array['B1','B2','B3'],
  '[{"home":0,"away":1,"round":1},{"home":0,"away":2,"round":2},{"home":1,"away":2,"round":3}]'::jsonb);

select pg_temp.as_super();
create temp table ctx as select
  (select id from tournaments where public_slug = 'cup-a')  as ta,
  (select id from tournaments where public_slug = 'cup-a2') as ta2,
  (select id from tournaments where public_slug = 'cup-b')  as tb;
grant select on ctx to anon, authenticated;

select pg_temp.expect_count('no tournament is listed by default',
  $$select count(*) from tournaments where listed$$, 0);

-- The organiser lists a tournament while it is still a draft.
select pg_temp.as_user('aaaaaaaa-0000-0000-0000-000000000001');
select pg_temp.expect_ok('an organiser can list their own tournament',
  $$update tournaments set listed = true where id = (select ta from ctx)$$);
select pg_temp.expect_true('the change was saved',
  $$select listed from tournaments where id = (select ta from ctx)$$);

-- Another organiser cannot list (or unlist) A's tournament.
select pg_temp.as_user('bbbbbbbb-0000-0000-0000-000000000002');
update tournaments set listed = true where id = (select ta2 from ctx);
select pg_temp.as_super();
select pg_temp.expect_true('another organiser cannot list A''s tournament',
  $$select not listed from tournaments where id = (select ta2 from ctx)$$);

-- Drafts never appear on Explore, listed or not.
select pg_temp.as_anon();
select pg_temp.expect_count('a visitor sees no listed draft',
  $$select count(*) from tournaments where listed and visibility = 'PUBLISHED'$$, 0);

-- Once published, the listed tournament appears; the unlisted one does not.
select pg_temp.as_user('aaaaaaaa-0000-0000-0000-000000000001');
update tournaments set visibility = 'PUBLISHED' where id in ((select ta from ctx), (select ta2 from ctx));

select pg_temp.as_anon();
select pg_temp.expect_count('a visitor sees the listed, published tournament',
  $$select count(*) from tournaments where listed and visibility = 'PUBLISHED'$$, 1);
select pg_temp.expect_count('a published but unlisted tournament stays link-only',
  $$select count(*) from tournaments where not listed and visibility = 'PUBLISHED'$$, 1);

-- Taking a listed tournament back to draft removes it from Explore at once.
select pg_temp.as_user('aaaaaaaa-0000-0000-0000-000000000001');
update tournaments set visibility = 'DRAFT' where id = (select ta from ctx);
select pg_temp.as_anon();
select pg_temp.expect_count('unpublishing removes it from Explore',
  $$select count(*) from tournaments where listed and visibility = 'PUBLISHED'$$, 0);

select pg_temp.as_super();
do $$
begin
  raise notice '--- % passed, % failed ---',
    current_setting('gs_test.passes'), current_setting('gs_test.fails');
  if current_setting('gs_test.fails')::int > 0 then
    raise exception 'explore tests failed';
  end if;
end $$;
rollback;
