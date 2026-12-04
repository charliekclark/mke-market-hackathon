import { supabase } from "@/lib/supabase";
import { miles } from "@/lib/geo";
import { rollup } from "@/lib/data";
import { METRIC_KEYS } from "@/lib/metrics";

/** Free Census geocoder (no key). */
export async function geocode(address: string) {
  const u = new URL("https://geocoding.geo.census.gov/geocoder/locations/onelineaddress");
  u.search = new URLSearchParams({ address, benchmark: "Public_AR_Current", format: "json" }).toString();
  const r = await fetch(u, { cache: "no-store" });
  if (!r.ok) throw new Error(`Geocoder ${r.status}`);
  const j = await r.json();
  const hit = j?.result?.addressMatches?.[0];
  if (!hit) throw new Error("Address not found by the Census geocoder");
  return { lat: hit.coordinates.y as number, lng: hit.coordinates.x as number, address: hit.matchedAddress as string };
}

/**
 * Radius summary: every census tract whose centroid falls within `radius` miles, rolled up
 * (sums for counts, household-weighted averages for medians and shares).
 */
export async function radiusSummary(market: string, lat: number, lng: number, radius: number) {
  const { data, error } = await supabase.from("acs_geo")
    .select(`geoid,name,year,lat,lng,population_prior,households,total_units,${METRIC_KEYS.join(",")}`)
    .eq("market_id", market).eq("level", "tract").not("lat", "is", null);
  if (error) throw error;
  const inside = (data as any[]).filter((t) => miles({ lat, lng }, { lat: t.lat, lng: t.lng }) <= radius);
  const year = inside[0]?.year;
  return {
    center: { lat, lng }, radius_miles: radius, tracts: inside.length,
    source: year ? `Census ACS ${year - 4}-${year} 5-year, tracts with centroid inside the radius` : "ACS tracts not loaded",
    totals: inside.length ? rollup(inside) : null,
    tract_ids: inside.map((t) => t.geoid),
  };
}
