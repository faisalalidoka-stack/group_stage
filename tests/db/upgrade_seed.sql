-- Data that exists BEFORE phase9 is applied (schema as of phase8).
insert into auth.users (id, email) values ('cccccccc-0000-0000-0000-000000000003', 'legacy@test');
insert into tournaments (id, admin_id, name, public_slug)
  values ('dddddddd-0000-0000-0000-000000000001', 'cccccccc-0000-0000-0000-000000000003', 'Legacy Cup', 'legacy');
insert into teams (id, tournament_id, name) values
  ('dddddddd-0000-0000-0000-0000000000a1', 'dddddddd-0000-0000-0000-000000000001', 'L1'),
  ('dddddddd-0000-0000-0000-0000000000a2', 'dddddddd-0000-0000-0000-000000000001', 'L2');
insert into players (id, team_id, name, number) values
  ('dddddddd-0000-0000-0000-0000000000b1', 'dddddddd-0000-0000-0000-0000000000a1', 'Legacy One', 9),
  ('dddddddd-0000-0000-0000-0000000000b2', 'dddddddd-0000-0000-0000-0000000000a2', 'Legacy Two', 10);
insert into matches (id, tournament_id, home_team_id, away_team_id, home_score, away_score, status, stage, round_number)
  values ('dddddddd-0000-0000-0000-0000000000c1', 'dddddddd-0000-0000-0000-000000000001',
          'dddddddd-0000-0000-0000-0000000000a1', 'dddddddd-0000-0000-0000-0000000000a2', 1, 0, 'FINISHED', 'GROUP', 1);
insert into goals (match_id, player_id, minute)
  values ('dddddddd-0000-0000-0000-0000000000c1', 'dddddddd-0000-0000-0000-0000000000b1', 12);
