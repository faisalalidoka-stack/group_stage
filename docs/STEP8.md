# Step 8: match-day scoring

Run `supabase/phase8.sql` after phase 7 (safe to re-run; existing matches are untouched).

## How it works

- **Goals are events.** Each goal has a player, minute, and an own-goal flag. An own goal counts for the other team and never counts as the player's goal on the top-scorers list.
- **Score is derived.** Once a match is started in **Live scoring**, its score is calculated from its goals by the database, so score and goal list cannot disagree. Matches entered by hand in Fixtures stay exactly as they were (typed score, optional scorers).
- **Status flow:** Up next, Start match (LIVE), Full time (FINISHED). Knockout matches that finish level ask for the penalty shootout, and finishing a semi-final creates the final and third-place match as before.
- **Mistakes:** *Undo* removes a goal while the match is live. After full time only the organiser can **Reopen** the match (or correct it in Fixtures; the editor shows the calculated score read-only and has an OG box per goal). A semi-final that has already produced the final cannot be reopened.
- **Public pages** update live, because the app already listens to matches and goals.

## Offline

Every action is saved on the phone first, then sent in order. If the connection drops, goals show as "waiting to send" and the score on that phone includes them. When the connection returns they are sent automatically. Each goal has a unique id, so a retry never counts twice. If the server refuses a queued action (for example a goal arrives after the organiser already ended the match) it is listed in red with the reason and does not block the rest.

Limits: the queue lives in that browser, so clearing site data while offline loses unsent goals; and goals sent after full time are refused (the organiser adds them in Fixtures).

## Scorekeepers (no account)

Live scoring tab > **Scorekeeper links**: give a helper a link (valid 6 hours to 7 days, max 30), they open it on their phone and can start matches, record and undo goals and press Full time for that one tournament, nothing else. Switch a link off at any time. Reopening a finished match stays organiser-only.

## Tests

`npm run test:db` now also runs `tests/db/test_live.sql` (derived score, own goals, retries, links, tournament isolation, knockout via live scoring). `npm run test:unit` covers the offline queue.

## Not built

- Unknown scorer (every goal needs a player from the squad; add players first).
- Half-time clock. The minute is suggested from kick-off and can be edited per goal.
- Cards and substitutions.
