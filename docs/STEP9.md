# Step 9: communication and content

Run `supabase/phase9.sql` after phase 8 (safe to re-run).

## Draft and published tournaments

- **Every existing tournament stays public** (backfilled as published; checked by the upgrade test).
- **New tournaments start as drafts.** A draft is invisible to everyone but its organiser on every table: teams, players, matches, goals, gallery, lineups and news. Share cards, link previews and the public page all say "not found".
- **Captain registration links keep working on a draft**, so you can collect squads before going public.
- Publish from the banner at the top of a draft, or from Settings (where you can also move it back to draft). The Dashboard shows a DRAFT badge.
- Live scoring and scorekeeper links need a published tournament (scorekeepers read the tournament like any visitor).
- Photos in the gallery bucket are still reachable by their exact (unguessable) URL even for a draft; only the pages and data are hidden.

## News

Admin > **News**: post short announcements (optional headline, up to 1,000 characters, pin to the top, edit, delete; 100 per tournament). They appear in a News box at the top of the public page (latest three, "Show all" for the rest). Plain text only, so nothing can inject markup. For instant updates on followers' screens, add the `announcements` table to the Realtime publication the same way as `matches`; otherwise it appears on the next page load.

## QR code and printables

Admin > Share > **QR code & printables**:

- QR code for the tournament link: download PNG (chat apps) or SVG (print shops), or copy the link.
- **Printable fixtures**: A4 sheet of every round with times, venues, a box to write the score if a match is not played yet, and a QR code in the corner.
- **Poster**: A4 poster with logo, name, dates, venue, team list and a big QR code.

Both open a clean page; use the browser's Print, then "Save as PDF" or a printer, and pick the paper size (the poster scales up to A3 with "Fit to page"). The organiser can print a draft; everyone else gets "not found".

## Tests

`npm run test:db` adds `tests/db/test_publishing.sql` (draft hiding on every table, who can publish, registration on drafts, scoring rules, announcement rules and limits) and an **upgrade check** that applies phase 9 on top of a database that already holds data and confirms nothing public disappears.
