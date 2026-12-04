"use client";
import { fmt } from "@/lib/metrics";
import type { Costar, CostarSubmarket } from "@/lib/costar";
import { COSTAR_MARKET, costarSubmarketsFor } from "@/config/costar";

type Area = { base: string; county: string };

function rollup(rows: CostarSubmarket[]) {
  const sum = (k: string) => rows.reduce((s, r) => s + Number(r[k] ?? 0), 0);
  const wavg = (k: string) => {
    let s = 0, n = 0;
    for (const r of rows) if (r[k] != null && r.inventory_units) { s += Number(r[k]) * Number(r.inventory_units); n += Number(r.inventory_units); }
    return n ? s / n : null;
  };
  return {
    inventory_units: sum("inventory_units"), under_constr_units: sum("under_constr_units"), absorption_12mo: sum("absorption_12mo"),
    delivered_12mo: sum("delivered_12mo"), vacancy_rate: wavg("vacancy_rate"), asking_rent: wavg("asking_rent"),
    effective_rent: wavg("effective_rent"), rent_growth: wavg("rent_growth"), cap_rate: wavg("cap_rate"), sale_price_unit: wavg("sale_price_unit"),
  };
}

const COLS: [string, string, "int" | "usd" | "pct"][] = [
  ["inventory_units", "Units", "int"], ["vacancy_rate", "Vacancy", "pct"], ["asking_rent", "Asking rent", "usd"],
  ["rent_growth", "Rent growth", "pct"], ["under_constr_units", "Under constr.", "int"], ["absorption_12mo", "12-mo absorption", "int"], ["cap_rate", "Cap rate", "pct"],
];

/** CoStar submarkets covering the selected municipalities, plus the market as a whole. */
export function CostarCard({ costar, sel }: { costar: Costar | null; sel: Area[] }) {
  if (!costar?.submarkets.length) return null;
  const mke = costar.submarkets.filter((s) => s.costar_market === COSTAR_MARKET);
  const names = [...new Set(sel.flatMap((a) => costarSubmarketsFor(a.base, a.county)))];
  const rows = mke.filter((s) => names.includes(s.submarket)).sort((a, b) => Number(b.inventory_units) - Number(a.inventory_units));
  const ytd = costar.trends.find((t) => t.slice === "all" && t.period === "YTD");
  const market = { inventory_units: ytd?.inventory_units, vacancy_rate: ytd?.vacancy_rate, asking_rent: ytd?.market_rent, rent_growth: ytd?.rent_growth,
    under_constr_units: ytd?.under_constr_units, absorption_12mo: null, cap_rate: ytd?.market_cap_rate } as Record<string, any>;
  const tot = rows.length > 1 ? rollup(rows) : null;

  return (
    <div className="card compare">
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 8 }}>
        <h4 className="lab-h4">Apartment market · CoStar</h4>
        <a className="meta" href="/market">Market report →</a>
      </div>
      {sel.length ? (
        rows.length ? (
          <table className="data" style={{ marginTop: 8 }}>
            <thead><tr><th>Submarket</th>{COLS.map(([k, l]) => <th key={k}>{l}</th>)}</tr></thead>
            <tbody>
              {rows.map((r) => <tr key={r.submarket}><td>{r.submarket}</td>{COLS.map(([k, , f]) => <td key={k}>{fmt(r[k], f)}</td>)}</tr>)}
              {tot && <tr className="total"><td>Combined</td>{COLS.map(([k, , f]) => <td key={k}>{fmt((tot as any)[k], f)}</td>)}</tr>}
              <tr><td className="muted">Milwaukee market</td>{COLS.map(([k, , f]) => <td key={k} className="muted">{fmt(market[k], f)}</td>)}</tr>
            </tbody>
          </table>
        ) : <p className="meta">No CoStar submarket mapped to this selection.</p>
      ) : (
        <dl className="kv">
          <dt>Vacancy</dt><dd>{fmt(market.vacancy_rate, "pct")}</dd>
          <dt>Asking rent / unit</dt><dd>{fmt(market.asking_rent, "usd")}</dd>
          <dt>Rent growth, 12 mo</dt><dd>{fmt(market.rent_growth, "pct")}</dd>
          <dt>Inventory</dt><dd>{fmt(market.inventory_units, "int")} units</dd>
          <dt>Under construction</dt><dd>{fmt(market.under_constr_units, "int")} units</dd>
          <dt>Market cap rate</dt><dd>{fmt(market.cap_rate, "pct")}</dd>
        </dl>
      )}
      <p className="meta" style={{ marginBottom: 0 }}>
        CoStar multifamily, as of {costar.submarkets_as_of}. Submarkets don&apos;t follow municipal lines; each municipality is assigned to the CoStar submarket(s) it falls in, and the City of Milwaukee spans six.
        Combined figures are inventory-weighted.
      </p>
    </div>
  );
}
