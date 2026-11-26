-- Phase 10: opt-in listing on the public Explore page.
-- ADDITIVE and safe to run more than once. Run after phase9.sql.
--
--  * `listed` is false for every tournament, existing and new. An organiser
--    turns it on from the Share tab to appear on /explore.
--  * Nothing else about visibility changes: a draft is still invisible to
--    everyone but its organiser (listed or not), and a published tournament
--    that is not listed still works for anyone with its link.

alter table tournaments
  add column if not exists listed boolean not null default false;

-- The Explore page asks for "published and listed, newest first".
create index if not exists tournaments_listed_idx
  on tournaments (published_at desc)
  where listed;
