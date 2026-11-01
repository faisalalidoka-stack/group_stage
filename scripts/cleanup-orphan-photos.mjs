#!/usr/bin/env node
// Finds captain photos that nothing points at (uploaded, then the submission
// failed or was rejected) and optionally deletes them.
//
//   SUPABASE_URL=https://xxx.supabase.co \
//   SUPABASE_SERVICE_ROLE_KEY=... \
//   node scripts/cleanup-orphan-photos.mjs            # dry run: only lists
//   node scripts/cleanup-orphan-photos.mjs --delete   # really deletes
//
// Optional: --min-age-hours=24 (default). Run it from your own machine or a
// scheduled job. The service role key must never be shipped to the browser.

import { createClient } from "@supabase/supabase-js";

const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!url || !key) {
  console.error("Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.");
  process.exit(1);
}

const doDelete = process.argv.includes("--delete");
const ageArg = process.argv.find((a) => a.startsWith("--min-age-hours="));
const hours = ageArg ? Number(ageArg.split("=")[1]) : 24;

if (!Number.isFinite(hours) || hours < 1) {
  console.error("--min-age-hours must be a number of at least 1.");
  process.exit(1);
}

const supabase = createClient(url, key, {
  auth: { persistSession: false, autoRefreshToken: false },
});

const { data, error } = await supabase.rpc("orphaned_registration_photos", {
  p_min_age: `${hours} hours`,
});

if (error) {
  console.error("Could not list orphaned photos:", error.message);
  process.exit(1);
}

console.log(`${data.length} orphaned photo(s) older than ${hours}h.`);

if (data.length === 0) process.exit(0);

for (const row of data.slice(0, 20)) console.log("  ", row.object_name);
if (data.length > 20) console.log(`   ...and ${data.length - 20} more`);

if (!doDelete) {
  console.log("Dry run. Re-run with --delete to remove them.");
  process.exit(0);
}

let removed = 0;

for (let i = 0; i < data.length; i += 100) {
  const batch = data.slice(i, i + 100).map((row) => row.object_name);
  const { error: removeError } = await supabase.storage
    .from("registration-photos")
    .remove(batch);

  if (removeError) {
    console.error("Delete failed:", removeError.message);
    process.exit(1);
  }

  removed += batch.length;
}

console.log(`Deleted ${removed} photo(s).`);
