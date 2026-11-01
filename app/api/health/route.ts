import { NextResponse } from "next/server";

import { createServerSupabase } from "@/lib/supabase-server";

// For uptime monitors (UptimeRobot, Better Stack, ...). Returns 200 only when
// the app can reach the database. It reveals nothing else.
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const { error } = await createServerSupabase()
      .from("tournaments")
      .select("id", { head: true, count: "exact" })
      .limit(1);

    if (error) throw error;

    return NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json(
      { ok: false },
      { status: 503, headers: { "Cache-Control": "no-store" } }
    );
  }
}
