import { NextRequest, NextResponse } from "next/server";
import { getMarkets } from "@/lib/supabase";
import { runSource, SOURCES, type Source } from "@/lib/ingest";

export const maxDuration = 300;
export const dynamic = "force-dynamic";

function authorized(req: NextRequest) {
  const secret = process.env.INGEST_SECRET;
  const given = req.headers.get("x-ingest-secret") ?? req.nextUrl.searchParams.get("secret");
  return !!secret && given === secret;
}

/** GET|POST /api/ingest?source=acs|boundaries|zillow|permits|laus|fmr|all&market=<id>|all */
async function handle(req: NextRequest) {
  if (!authorized(req)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const src = req.nextUrl.searchParams.get("source") ?? "all";
  const mkt = req.nextUrl.searchParams.get("market") ?? "all";
  const sources: Source[] = src === "all" ? [...SOURCES] : (src.split(",").filter((s) => (SOURCES as readonly string[]).includes(s)) as Source[]);
  const markets = (await getMarkets()).filter((m) => mkt === "all" || mkt.split(",").includes(m.id));
  const results = [];
  for (const m of markets) for (const s of sources) results.push(await runSource(s, m));
  return NextResponse.json({ results });
}

export const GET = handle;
export const POST = handle;
