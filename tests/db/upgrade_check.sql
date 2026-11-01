-- After phase9 is applied on top of existing data: nothing that was public may disappear.
\set ON_ERROR_STOP on
begin;
\i tests/db/_helpers.sql
select pg_temp.as_super();
select pg_temp.expect_true('existing tournaments are backfilled as PUBLISHED',
  $$select visibility = 'PUBLISHED' and published_at is not null from tournaments where public_slug = 'legacy'$$);
select pg_temp.as_anon();
select pg_temp.expect_true('a visitor still sees the existing tournament and its content',
  $$select (select count(*) from tournaments where public_slug = 'legacy') = 1
      and (select count(*) from teams) = 2
      and (select count(*) from players) = 2
      and (select count(*) from matches) = 1
      and (select count(*) from goals) = 1$$);
select pg_temp.as_user('cccccccc-0000-0000-0000-000000000003');
select public.create_tournament('Fresh', 'fresh', null, array['F1','F2','F3'],
  '[{"home":0,"away":1,"round":1},{"home":0,"away":2,"round":2},{"home":1,"away":2,"round":3}]'::jsonb);
select pg_temp.expect_true('a tournament created after the upgrade is a draft',
  $$select visibility = 'DRAFT' from tournaments where public_slug = 'fresh'$$);
select pg_temp.as_anon();
select pg_temp.expect_count('and a visitor cannot see it',
  $$select count(*) from tournaments where public_slug = 'fresh'$$, 0);
select pg_temp.as_super();
do $$
begin
  raise notice '--- % passed, % failed ---',
    current_setting('gs_test.passes'), current_setting('gs_test.fails');
  if current_setting('gs_test.fails')::int > 0 then
    raise exception 'upgrade check failed';
  end if;
end $$;
rollback;
