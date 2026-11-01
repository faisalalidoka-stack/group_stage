# Step 7: security, testing and deployment

## Apply order

Existing project: run `supabase/phase6.sql`, then `supabase/phase7.sql` (both safe to re-run). `policies.sql` is run once, ever.

## What phase 7 closes (found by the new tests)

| Gap | Fix |
|---|---|
| An organiser could score with, name as player of the match, or line up another organiser's players, and could build a match from another tournament's teams. The delete-restrict rules meant this could block the other organiser from deleting their players or tournament. | Integrity triggers on `matches`, `goals`, `lineups`, `lineup_players`, `teams`. |
| A match's stage or tournament could be rewritten by hand. | Immutable. |
| Knockout matches could be saved through the group function, skipping the shootout and locking rules. | `save_match_result` refuses non-group matches unless called by `save_knockout_result`. |
| Captain link had no spam protection. | 60 players / 10 min per link, 300 / hour per network (hashed), 200 total on unlimited links. |
| Captain photo URLs were only pattern-checked. | Must be a plain URL in the link's own folder, the file must exist, optional pinned origin. |
| A link could be used to fill the photo bucket. | 300 files per link; 2 MB JPEG limit already on the bucket. |
| Gallery bucket accepted any file. | 5 MB, JPEG/PNG/WebP. |
| Signed-out visitors could execute organiser functions (they failed later, but should not be reachable). | Execute revoked from `anon`. |

## Staging project (do this before touching production)

1. Create a second Supabase project (`group-stage-staging`).
2. Build its schema from production, not from `tests/db/01_base_schema.sql` (that file is a reconstruction for local tests): `pg_dump --schema-only --no-owner "$PROD_DB_URL" > schema.sql`, apply to staging, then run `policies.sql` only if the dump did not already include the policies.
3. Apply `phase1` to `phase7` in order.
4. Pin captain photos to the project (recommended, per project):
   ```sql
   insert into app_config (key, value)
   values ('storage_origin', 'https://YOUR-PROJECT.supabase.co')
   on conflict (key) do update set value = excluded.value;
   ```
5. Run the permission tests against staging (they roll back, nothing is left behind). They may need small changes because real `auth.users` has more columns than the local stub:
   ```
   psql "$STAGING_DB_URL" -f tests/db/test_security.sql
   psql "$STAGING_DB_URL" -f tests/db/test_knockout.sql
   ```
6. Repeat on production only after staging is green.

## Email (so sign-up and reset are not capped)

Supabase dashboard > Authentication > SMTP settings: add a custom provider (Resend, Brevo, SendGrid, ...) and verify your sending domain (SPF and DKIM). Then Authentication > URL Configuration: set Site URL to your domain and add `https://YOUR-DOMAIN/auth/callback` and `https://YOUR-DOMAIN/auth/reset` (and the staging equivalents) to Redirect URLs. Optional: Authentication > Attack Protection > CAPTCHA protects sign-up and sign-in (a captcha on captain registration is **not** built).

## Vercel

1. Import the repo. Framework: Next.js, defaults are fine.
2. Environment variables (see `.env.example`):
   - **Production**: production Supabase URL and publishable key, `NEXT_PUBLIC_SITE_URL=https://YOUR-DOMAIN`.
   - **Preview**: the **staging** Supabase project, so previews never touch real data.
   - `NEXT_PUBLIC_CONTACT_EMAIL` for the privacy page.
   - Never add the service role key to Vercel.
3. Settings > Domains: add the domain and set the DNS records Vercel shows.
4. After the first deploy open `/api/health` (should say `{"ok":true}`).

## Backups

- Turn on Supabase backups for the production project (Database > Backups; daily backups and point-in-time recovery depend on your plan, check yours).
- Independent copy, from your own machine: `pg_dump --no-owner "$PROD_DB_URL" -Fc -f backup-$(date +%F).dump`. Photos are in Storage and are not in a database dump, keep that in mind.
- **Test a restore** into an empty staging project: `pg_restore --no-owner -d "$STAGING_DB_URL" backup.dump`, open the app against staging and check a tournament loads. A backup you have not restored is not a backup.

## Abuse and housekeeping

- Orphaned captain photos (uploaded, then the submission failed or was rejected): `SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... npm run cleanup:photos` (dry run), add `-- --delete` to remove. Monthly is plenty.
- Forget network hashes after 30 days (privacy). If `pg_cron` is enabled:
  ```sql
  select cron.schedule('purge-submission-ips', '15 3 * * *',
    $$select public.purge_old_submission_ips()$$);
  ```
  otherwise run `select public.purge_old_submission_ips();` now and then.
- Close registration links (revoke) when a team has finished registering. Approved photos live under the link's folder, so the link address can be seen in a player photo URL while the link is still open.

## Monitoring

- Point an uptime monitor (UptimeRobot, Better Stack) at `/api/health`.
- Errors show on `app/error.tsx` and are logged to the browser console and Vercel runtime logs. For alerts and stack traces add Sentry (`npx @sentry/wizard@latest -i nextjs`) once you have an account and DSN.

## Privacy

`/privacy` is a plain-language template, not legal advice. Have it reviewed, and check whether Uganda's Data Protection and Privacy Act, 2019 obliges you to register with the Personal Data Protection Office, because you hold names and photos of people, many of them minors.

## Tests (kept in the project)

- `npm run typecheck`, `npm run lint`, `npm run build`
- `npm run test:db`: builds a throwaway local Postgres, applies every migration twice, runs the knockout and security suites (`STAGE_ENUMS=1` re-runs with real enum columns). Needs `psql` and a Postgres you can create databases in (`ADMIN_URL=postgresql://postgres:postgres@localhost:5432`).
- `npm run test:e2e`: browser smoke tests (`npx playwright install chromium` once). Set `PLAYWRIGHT_BASE_URL` to test a deployed staging site; set `E2E_EMAIL` / `E2E_PASSWORD` for the sign-in test.
- GitHub Actions (`.github/workflows/ci.yml`) runs typecheck, lint, build and the database suites on every push.

## Known and accepted

- An organiser can still edit their **own** data directly through the API (RLS only separates organisers from each other). The integrity triggers stop them breaking links between records, not every rule inside their own tournament.
- No Content-Security-Policy yet (Next needs nonces for it); the other security headers are on.
- The per-network throttle relies on the platform's `cf-connecting-ip` / `x-forwarded-for` header. After deploying, confirm it on staging: submit 61 players through one link and check the 61st is refused, then check `select submitted_ip from player_registration_submissions limit 3;` is not null.
