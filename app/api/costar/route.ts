import { NextRequest, NextResponse } from "next/server";
import { getCostar } from "@/lib/costar";
import { DEFAULT_MARKET } from "@/config/region";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const market = req.nextUrl.searchParams.get("market") ?? DEFAULT_MARKET;
  return NextResponse.json(await getCostar(market), { headers: { "cache-control": "private, max-age=300" } });
}
