import { NextRequest, NextResponse } from "next/server";
import { rpc } from "@/lib/supabase";
import { parseCostarCsv } from "@/lib/costarCsv";
import { DEFAULT_MARKET } from "@/config/region";

export const dynamic = "force-dynamic";

/** POST { csv, as_of } with x-ingest-secret: load a CoStar submarket export. */
export async function POST(req: NextRequest) {
  if (!process.env.INGEST_SECRET || req.headers.get("x-ingest-secret") !== process.env.INGEST_SECRET) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  try {
    const { csv, as_of, market } = await req.json();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(as_of ?? "")) throw new Error("as_of must be YYYY-MM-DD");
    const { rows, columns, ignored } = parseCostarCsv(String(csv ?? ""));
    const n = await rpc<number>("costar_load", { p_kind: "submarkets", p_market: market ?? DEFAULT_MARKET, p_as_of: as_of, p_rows: rows });
    const message = `CoStar export: ${n} submarkets in ${new Set(rows.map((r) => r.costar_market)).size} markets; columns ${columns.length}${ignored.length ? `, ignored: ${ignored.join(", ")}` : ""}`;
    await rpc("log_ingest", { p_source: "costar_csv", p_market: market ?? DEFAULT_MARKET, p_status: "ok", p_rows: n, p_message: message });
    return NextResponse.json({ rows: n, message });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 400 });
  }
}
