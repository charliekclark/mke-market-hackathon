import { NextRequest, NextResponse } from "next/server";
import { supabase } from "@/lib/supabase";
import { METRIC_KEYS } from "@/lib/metrics";
import { DEFAULT_MARKET } from "@/config/region";

export const revalidate = 3600;

/** GET /api/geo?layer=tracts|areas|zips&market=<id> → GeoJSON FeatureCollection */
export async function GET(req: NextRequest) {
  const layer = req.nextUrl.searchParams.get("layer") ?? "areas";
  const market = req.nextUrl.searchParams.get("market") ?? DEFAULT_MARKET;

  if (layer === "tracts" || layer === "areas") {
    const level = layer === "tracts" ? "tract" : "cousub";
    const features: object[] = [];
    for (let from = 0; ; from += 1000) {
      const { data, error } = await supabase
        .from("acs_geo")
        .select(`geoid,name,year,geometry,${METRIC_KEYS.join(",")}`)
        .eq("market_id", market).eq("level", level).not("geometry", "is", null).gt("population", 0)
        .range(from, from + 999);
      if (error) return NextResponse.json({ error: error.message }, { status: 500 });
      // Feature ids must be numbers for feature-state: tract → last 9 digits; municipality → county + cousub (8 digits).
      for (const { geometry, ...props } of data as any[]) features.push({ type: "Feature", id: Number(props.geoid.slice(level === "tract" ? -9 : 2)), geometry, properties: props });
      if (data.length < 1000) break;
    }
    return NextResponse.json({ type: "FeatureCollection", features });
  }

  const [{ data: geo, error: e1 }, { data: z, error: e2 }] = await Promise.all([
    supabase.from("zcta_geo").select("zcta,geometry").eq("market_id", market),
    supabase.from("zillow_latest").select("*").eq("market_id", market).eq("index", "zori").eq("region_type", "zip"),
  ]);
  if (e1 || e2) return NextResponse.json({ error: (e1 ?? e2)!.message }, { status: 500 });
  const byZip = new Map((z ?? []).map((r: any) => [r.region, r]));
  const features = (geo ?? []).map((g: any) => {
    const r: any = byZip.get(g.zcta) ?? {};
    const yoy = r.value && r.value_12m_ago ? r.value / r.value_12m_ago - 1 : null;
    return { type: "Feature", id: Number(g.zcta), geometry: g.geometry, properties: { zip: g.zcta, city: r.city ?? null, month: r.month ?? null, zori: r.value ?? null, zori_yoy: yoy } };
  });
  return NextResponse.json({ type: "FeatureCollection", features });
}
