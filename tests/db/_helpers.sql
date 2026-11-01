-- Shared helpers, loaded by each test file with \i. Everything lives in
-- pg_temp, so nothing is left in the database afterwards.

select set_config('gs_test.fails', '0', false);
select set_config('gs_test.passes', '0', false);

create function pg_temp.as_user(u uuid) returns void language plpgsql as $$
begin
  perform set_config('role', 'authenticated', false);
  perform set_config('request.jwt.claims',
    json_build_object('sub', u::text, 'role', 'authenticated')::text, false);
end $$;

create function pg_temp.as_anon() returns void language plpgsql as $$
begin
  perform set_config('role', 'anon', false);
  perform set_config('request.jwt.claims', '', false);
end $$;

create function pg_temp.as_super() returns void language plpgsql as $$
begin
  perform set_config('role', 'postgres', false);
  perform set_config('request.jwt.claims', '', false);
end $$;

create function pg_temp.record(ok boolean, label text, detail text default '')
returns void language plpgsql as $$
begin
  if ok then
    perform set_config('gs_test.passes',
      (current_setting('gs_test.passes')::int + 1)::text, false);
    raise notice 'PASS  %', label;
  else
    perform set_config('gs_test.fails',
      (current_setting('gs_test.fails')::int + 1)::text, false);
    raise notice 'FAIL  %  %', label, detail;
  end if;
end $$;

-- The statement must succeed.
create function pg_temp.expect_ok(label text, stmt text) returns void
language plpgsql as $$
begin
  begin
    execute stmt;
    perform pg_temp.record(true, label);
  exception when others then
    perform pg_temp.record(false, label, 'raised: ' || sqlerrm);
  end;
end $$;

-- The statement must raise an error (optionally containing msg).
create function pg_temp.expect_fail(label text, stmt text, msg text default null)
returns void language plpgsql as $$
begin
  begin
    execute stmt;
    perform pg_temp.record(false, label, 'expected an error but it succeeded');
  exception when others then
    if msg is null or sqlerrm ilike '%' || msg || '%' then
      perform pg_temp.record(true, label);
    else
      perform pg_temp.record(false, label,
        'wrong error: ' || sqlerrm || ' (wanted "' || msg || '")');
    end if;
  end;
end $$;

-- A query that returns one bigint must equal want.
create function pg_temp.expect_count(label text, stmt text, want bigint)
returns void language plpgsql as $$
declare got bigint;
begin
  begin
    execute stmt into got;
    perform pg_temp.record(got = want, label,
      'got ' || coalesce(got::text, 'null') || ', wanted ' || want);
  exception when others then
    perform pg_temp.record(false, label, 'raised: ' || sqlerrm);
  end;
end $$;

-- Exactly the same, for a statement that returns a boolean.
create function pg_temp.expect_true(label text, stmt text) returns void
language plpgsql as $$
declare got boolean;
begin
  begin
    execute stmt into got;
    perform pg_temp.record(coalesce(got, false), label, 'was ' || coalesce(got::text, 'null'));
  exception when others then
    perform pg_temp.record(false, label, 'raised: ' || sqlerrm);
  end;
end $$;
