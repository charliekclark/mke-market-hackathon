import { getCostar, costarForArea } from "@/lib/costar";
import { supabase, type Market, type Site } from "@/lib/supabase";
import { METRIC_KEYS } from "@/lib/metrics";
import { parseMuniName } from "@/lib/names";

export type CountyRow = Record<string, any> & { geoid: string; name: string; population: number | null; population_prior: number | null };

export type MarketSummary = {
  market: Market;
  counties: CountyRow[];
  totals: Record<string, number | null>;
  fmr: { county_fips: string; area_name: string; year: number; efficiency: number; br1: number; br2: number; br3: number; br4: number }[];
  zoriMetro: { month: string; value: number }[];
  zhviMetro: { month: string; value: number }[];
  zoriZips: { region: string; city: string | null; month: string; value: number; value_12m_ago: number | null }[];
  laus: { geoid: string; month: string; unemployment_rate: number | null; labor_force: number | null }[];
  permits: { geoid: string; year: number; units_total: number; units_1: number; units_2_4: number; units_5_plus: number }[];
  sites: Site[];
};

/** Household-weighted average: the stand-in for a median across several areas (labelled as such in the UI). */
export const wavg = (rows: Record<string, any>[], k: string, w = "households") => {
  let s = 0, n = 0;
  for (const r of rows) if (r[k] !== null && r[k] !== undefined && r[w]) { s += Number(r[k]) * Number(r[w]); n += Number(r[w]); }
  return n ? s / n : null;
};

export const MEDIAN_KEYS = ["median_hh_income", "per_capita_income", "median_gross_rent", "median_home_value", "median_age", "renter_share", "vacancy_rate",
  "rent_burden_share", "bachelors_plus_share", "poverty_rate", "multifamily_share", "built_2010_plus_share", "unemployment_rate", "mean_commute_min"];

export function rollup(rows: Record<string, any>[]) {
  const pop = rows.reduce((a, r) => a + Number(r.population ?? 0), 0);
  const popPrior = rows.reduce((a, r) => a + Number(r.population_prior ?? 0), 0);
  const out: Record<string, number | null> = {
    population: pop || null,
    population_growth_5yr: pop && popPrior ? pop / popPrior - 1 : null,
    households: rows.reduce((a, r) => a + Number(r.households ?? 0), 0) || null,
    total_units: rows.reduce((a, r) => a + Number(r.total_units ?? 0), 0) || null,
  };
  for (const k of MEDIAN_KEYS) out[k] = wavg(rows, k);
  return out;
}

export async function getMarketSummary(marketId: string): Promise<MarketSummary | null> {
  const { data: market } = await supabase.from("markets").select("*").eq("id", marketId).maybeSingle();
  if (!market) return null;
  const [c, f, zm, hm, zz, l, p, s] = await Promise.all([
    supabase.from("acs_geo").select(`geoid,name,year,population_prior,households,total_units,${METRIC_KEYS.join(",")}`).eq("market_id", marketId).eq("level", "county").order("population", { ascending: false }),
    supabase.from("hud_fmr").select("*").eq("market_id", marketId).order("county_fips"),
    supabase.from("zillow").select("month,value").eq("market_id", marketId).eq("index", "zori").eq("region_type", "metro").order("month"),
    supabase.from("zillow").select("month,value").eq("market_id", marketId).eq("index", "zhvi").eq("region_type", "metro").order("month"),
    supabase.from("zillow_latest").select("region,city,month,value,value_12m_ago").eq("market_id", marketId).eq("index", "zori").eq("region_type", "zip").order("value", { ascending: false }),
    supabase.from("laus").select("geoid,month,unemployment_rate,labor_force").eq("market_id", marketId).eq("level", "county").order("month"),
    supabase.from("permits").select("*").eq("market_id", marketId).eq("level", "county").order("year"),
    supabase.from("sites").select("*").eq("market_id", marketId).order("name"),
  ]);
  const counties = (c.data ?? []) as unknown as CountyRow[];
  return {
    market: market as Market,
    counties,
    totals: rollup(counties),
    fmr: (f.data ?? []) as any,
    zoriMetro: (zm.data ?? []) as any,
    zhviMetro: (hm.data ?? []) as any,
    zoriZips: (zz.data ?? []) as any,
    laus: (l.data ?? []) as any,
    permits: (p.data ?? []) as any,
    sites: (s.data ?? []) as Site[],
  };
}

/** One row per municipality with ACS metrics plus the latest Zillow, permits and unemployment figures. */
export type AreaRow = Record<string, any> & {
  geoid: string; name: string; base: string; kind: string; county: string; county_fips: string; year: number;
  zori: number | null; zori_yoy: number | null; zori_month: string | null;
  zhvi: number | null; zhvi_yoy: number | null; zhvi_month: string | null;
  permits_year: number | null; permits_total: number | null; permits_5_plus: number | null; permits_5yr_total: number | null; permits_5yr_5_plus: number | null;
  laus_rate: number | null; laus_month: string | null;
};

export async function getAreas(marketId: string): Promise<AreaRow[]> {
  const [a, z, p, l, cs] = await Promise.all([
    supabase.from("acs_geo").select(`geoid,name,year,county_fips,lat,lng,population_prior,households,total_units,${METRIC_KEYS.join(",")}`)
      .eq("market_id", marketId).eq("level", "cousub").gt("population", 0).order("population", { ascending: false }),
    supabase.from("zillow_latest").select("index,area_geoid,month,value,value_12m_ago").eq("market_id", marketId).eq("region_type", "city"),
    supabase.from("permits").select("geoid,year,units_total,units_5_plus").eq("market_id", marketId).eq("level", "cousub"),
    supabase.from("laus").select("geoid,month,unemployment_rate").eq("market_id", marketId).eq("level", "cousub").order("month", { ascending: false }).limit(2000),
    getCostar(marketId),
  ]);
  if (a.error) throw a.error;
  const zl = new Map<string, any>();
  for (const r of (z.data ?? []) as any[]) zl.set(`${r.index}|${r.area_geoid}`, r);
  const permitYears = [...new Set(((p.data ?? []) as any[]).map((r) => r.year))].sort((x, y) => y - x);
  const lastYear = permitYears[0] ?? null;
  const last5 = new Set(permitYears.slice(0, 5));
  const lausLatest = new Map<string, any>();
  for (const r of (l.data ?? []) as any[]) if (!lausLatest.has(r.geoid) && r.unemployment_rate !== null) lausLatest.set(r.geoid, r);

  return ((a.data ?? []) as any[]).filter((r) => r.name).map((r) => {
    const { base, kind, county } = parseMuniName(r.name);
    const zo = zl.get(`zori|${r.geoid}`), zh = zl.get(`zhvi|${r.geoid}`);
    const pr = ((p.data ?? []) as any[]).filter((x) => x.geoid === r.geoid);
    const pl = pr.find((x) => x.year === lastYear);
    const lr = lausLatest.get(r.geoid);
    return {
      ...r, base, kind, county,
      zori: zo?.value ?? null, zori_yoy: zo?.value && zo?.value_12m_ago ? zo.value / zo.value_12m_ago - 1 : null, zori_month: zo?.month ?? null,
      zhvi: zh?.value ?? null, zhvi_yoy: zh?.value && zh?.value_12m_ago ? zh.value / zh.value_12m_ago - 1 : null, zhvi_month: zh?.month ?? null,
      permits_year: pr.length ? lastYear : null,
      permits_total: pl ? Number(pl.units_total) : pr.length ? 0 : null,
      permits_5_plus: pl ? Number(pl.units_5_plus) : pr.length ? 0 : null,
      permits_5yr_total: pr.length ? pr.filter((x) => last5.has(x.year)).reduce((s, x) => s + Number(x.units_total), 0) : null,
      permits_5yr_5_plus: pr.length ? pr.filter((x) => last5.has(x.year)).reduce((s, x) => s + Number(x.units_5_plus), 0) : null,
      laus_rate: lr?.unemployment_rate ?? null, laus_month: lr?.month ?? null,
      ...costarForArea(base, county, cs.submarkets),
    } as AreaRow;
  });
}

export async function topTracts(marketId: string, metric: string, order: "desc" | "asc", limit: number, minPopulation = 500) {
  if (!METRIC_KEYS.includes(metric as any)) throw new Error(`Unknown metric ${metric}`);
  const { data, error } = await supabase
    .from("acs_geo")
    .select(`geoid,name,population,${metric}`)
    .eq("market_id", marketId).eq("level", "tract").gte("population", minPopulation).not(metric, "is", null)
    .order(metric, { ascending: order === "asc" }).limit(limit);
  if (error) throw error;
  return data;
}
