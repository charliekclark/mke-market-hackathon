import { NextRequest, NextResponse } from "next/server";
import { getAreas } from "@/lib/data";
import { supabase } from "@/lib/supabase";
import { DEFAULT_MARKET } from "@/config/region";

export const revalidate = 600;

/** GET /api/areas?market=<id> → every municipality with ACS, Zillow, permits and LAUS figures, plus the metro ZORI/ZHVI for reference. */
export async function GET(req: NextRequest) {
  const market = req.nextUrl.searchParams.get("market") ?? DEFAULT_MARKET;
  try {
    const [areas, metro] = await Promise.all([
      getAreas(market),
      supabase.from("zillow_latest").select("index,month,value,value_12m_ago").eq("market_id", market).eq("region_type", "metro"),
    ]);
    return NextResponse.json({ areas, metro: metro.data ?? [] });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
