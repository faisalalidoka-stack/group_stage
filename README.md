# Group Stage

Create. Compete. Share. Tournament management for football leagues.

Next.js 16 · React 19 · Supabase · Tailwind 4

## Setup

1. `npm install`
2. Create `.env.local`:
   ```
   NEXT_PUBLIC_SUPABASE_URL=...
   NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=...
   ```
3. In the Supabase SQL Editor run, in order: `supabase/policies.sql` (skip if already applied), `supabase/phase1.sql`, `supabase/phase2.sql`, `supabase/phase3.sql`, `supabase/phase4.sql`, `supabase/phase5.sql` through `supabase/phase10.sql` (all additive and safe to re-run). `supabase/verify.sql` is a read-only health check you can run at any time.
4. Supabase > Authentication > URL Configuration: add `http://localhost:3000/auth/callback`
   (and your production URL) to Redirect URLs.
5. `npm run dev`

## Routes

- `/` sign in, create account, forgot password
- `/explore` public list of tournaments whose organisers opted in (Settings tab > Show on the Explore page; needs `phase10.sql`)
- `/about` what Group Stage is
- `/dashboard` My Tournaments
- `/dashboard/new` create a tournament
- `/admin/[slug]` tournament dashboard (owner only); the Teams tab is the Squad Manager (teams, crests, players, photos, bulk add); the Lineups tab is the Lineup Studio; the Share tab is the Share Centre; the Settings tab holds name, venue, dates, logo and cover; the Registration tab manages registration links and the approval queue
- `/register/[token]` public team-captain registration page (no account needed)
- `/t/[slug]` public tournament page (standings, fixtures, lineups, leaders, gallery, share)
- `/t/[slug]/screen` venue screen: a full-screen slideshow of live scores, standings, results, top scorers and news for a TV or projector. Press F for full screen, Space to pause, arrows to change slide. Options: `?interval=20` (seconds per slide, 5 to 60), `?slides=live,standings` (any of champions, live, bracket, standings, results, upcoming, scorers, news)
- `/t/[slug]/m/[matchId]` public match page (score, events, lineups, share). Add `?card=lineup` to preview the lineup image when the link is pasted
- `/api/card/{tournament|match|lineup}/{slug or match id}?format=og|square|story` share-card images (`&download=1` to save)

## Look and feel

One design for the whole app, defined in `app/globals.css`: deep navy surfaces (`#070B14`), indigo brand (`#5B42FF`) and lime accent (`#DDF932`), set in Geist. The old `emerald-*` colour scale is re-pointed to the lime accent there, so existing screens follow the brand without edits. Change the values in `:root` and `@theme` to re-theme everything. Print pages (poster, fixtures sheet) stay light on purpose.
