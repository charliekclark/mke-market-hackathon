import { NextRequest, NextResponse } from "next/server";
import { getMarkets } from "@/lib/supabase";
import { runSource, SOURCES } from "@/lib/ingest";

export const maxDuration = 300;
export const dynamic = "force-dynamic";

/** Monthly refresh (vercel.json). Vercel sends `Authorization: Bearer $CRON_SECRET` when CRON_SECRET is set. */
export async function GET(req: NextRequest) {
  const cron = process.env.CRON_SECRET;
  if (!cron || req.headers.get("authorization") !== `Bearer ${cron}`) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const results = [];
  for (const m of await getMarkets()) {
    // Monthly-changing sources only; ACS, tracts and permits change yearly (run them from /data).
    for (const s of SOURCES.filter((x) => ["zillow", "laus", "fmr"].includes(x))) results.push(await runSource(s, m));
  }
  return NextResponse.json({ results });
}
