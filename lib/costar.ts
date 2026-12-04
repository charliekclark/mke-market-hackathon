import { rpc } from "@/lib/supabase";
import { costarSubmarketsFor } from "@/config/costar";

export type CostarSubmarket = Record<string, any> & {
  costar_market: string; submarket: string; map_no: number | null; inventory_units: number | null;
  vacancy_rate: number | null; asking_rent: number | null; rent_growth: number | null;
};
export type CostarTrend = Record<string, any> & { slice: "all" | "4-5" | "3" | "1-2"; period: string; year: number | null; forecast: boolean };
export type CostarPipeline = Record<string, any> & { id: number; name: string; address: string | null; units: number; lat: number | null; lng: number | null };
export type Costar = {
  submarkets_as_of: string | null; trends_as_of: string | null; pipeline_as_of: string | null;
  submarkets: CostarSubmarket[]; trends: CostarTrend[]; pipeline: CostarPipeline[];
};

const EMPTY: Costar = { submarkets_as_of: null, trends_as_of: null, pipeline_as_of: null, submarkets: [], trends: [], pipeline: [] };

/** Licensed CoStar data, read server-side through a secret-gated function. */
export async function getCostar(marketId: string): Promise<Costar> {
  try {
    return (await rpc<Costar>("costar_data", { p_market: marketId })) ?? EMPTY;
  } catch {
    return EMPTY;
  }
}

/** Inventory-weighted roll-up of several submarkets (sums for unit counts). */
export function rollupSubmarkets(rows: CostarSubmarket[]) {
  const SUM = ["inventory_units", "vacancy_units", "delivered_12mo", "under_constr_units", "absorption_12mo", "sales_vol_12mo", "buildings", "asset_value"];
  const AVG = ["vacancy_rate", "stabilized_vacancy", "asking_rent", "asking_rent_sf", "rent_growth", "effective_rent", "concession", "sale_price_unit", "cap_rate"];
  const out: Record<string, number | null> = {};
  for (const k of SUM) {
    const have = rows.filter((r) => r[k] != null);
    out[k] = have.length ? have.reduce((s, r) => s + Number(r[k]), 0) : null;
  }
  for (const k of AVG) {
    let s = 0, n = 0;
    for (const r of rows) if (r[k] != null && r.inventory_units) { s += Number(r[k]) * Number(r.inventory_units); n += Number(r.inventory_units); }
    out[k] = n ? s / n : null;
  }
  out.under_constr_pct = out.inventory_units && out.under_constr_units != null ? out.under_constr_units / out.inventory_units : null;
  return out;
}

/** CoStar submarket fields joined onto a municipality (inventory-weighted when it spans several). */
export function costarForArea(base: string, county: string, subs: CostarSubmarket[]) {
  const names = costarSubmarketsFor(base, county);
  const rows = subs.filter((s) => names.includes(s.submarket));
  if (!rows.length) return { costar_submarkets: names, costar_vacancy: null, costar_rent: null, costar_rent_growth: null, costar_cap_rate: null };
  const r = rollupSubmarkets(rows);
  return { costar_submarkets: names, costar_vacancy: r.vacancy_rate, costar_rent: r.asking_rent, costar_rent_growth: r.rent_growth, costar_cap_rate: r.cap_rate };
}
