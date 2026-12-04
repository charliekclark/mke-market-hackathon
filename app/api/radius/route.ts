import { NextRequest, NextResponse } from "next/server";
import { geocode, radiusSummary } from "@/lib/radius";
import { DEFAULT_MARKET } from "@/config/region";

export const dynamic = "force-dynamic";

/** GET /api/radius?address=...|lat=&lng=&miles=2&market=mke */
export async function GET(req: NextRequest) {
  const q = req.nextUrl.searchParams;
  try {
    let lat = Number(q.get("lat")), lng = Number(q.get("lng")), address: string | null = null;
    if (q.get("address")) ({ lat, lng, address } = await geocode(q.get("address")!));
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) throw new Error("Give an address or lat/lng");
    const r = Math.min(Math.max(Number(q.get("miles") ?? 2), 0.25), 10);
    return NextResponse.json({ address, ...(await radiusSummary(q.get("market") ?? DEFAULT_MARKET, lat, lng, r)) });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 400 });
  }
}
