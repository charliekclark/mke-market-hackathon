"use client";
import { useMemo, useState } from "react";
import { LineChart, BarChart, type Series } from "@/components/Charts";
import { fmt } from "@/lib/metrics";
import type { Costar, CostarSubmarket } from "@/lib/costar";
import { COSTAR_MARKET } from "@/config/costar";

const SLICES = [
  { id: "all", name: "Market", color: "var(--cat-1)" },
  { id: "4-5", name: "4 & 5 Star", color: "var(--cat-2)" },
  { id: "3", name: "3 Star", color: "var(--cat-3)" },
  { id: "1-2", name: "1 & 2 Star", color: "var(--cat-4)" },
] as const;

const pct = (v: number) => `${(v * 100).toFixed(1)}%`;
const usd = (v: number) => `$${Math.round(v).toLocaleString("en-US")}`;
const int = (v: number) => Math.round(v).toLocaleString("en-US");

type Col = { key: string; label: string; f: "int" | "usd" | "pct" | "num" };
const SUB_COLS: Col[] = [
  { key: "inventory_units", label: "Units", f: "int" }, { key: "vacancy_rate", label: "Vacancy", f: "pct" }, { key: "stabilized_vacancy", label: "Stabilized vac.", f: "pct" },
  { key: "asking_rent", label: "Asking rent", f: "usd" }, { key: "effective_rent", label: "Effective rent", f: "usd" }, { key: "rent_growth", label: "Rent growth", f: "pct" },
  { key: "concession", label: "Concession", f: "pct" }, { key: "absorption_12mo", label: "12-mo absorp.", f: "int" }, { key: "delivered_12mo", label: "12-mo deliv.", f: "int" },
  { key: "under_constr_units", label: "Under constr.", f: "int" }, { key: "under_constr_pct", label: "UC % inv.", f: "pct" },
  { key: "sale_price_unit", label: "Price / unit", f: "usd" }, { key: "cap_rate", label: "Cap rate", f: "pct" },
];

export function MarketReport({ c }: { c: Costar }) {
  const tr = (slice: string) => c.trends.filter((t) => t.slice === slice && t.year != null).sort((a, b) => Number(a.year) - Number(b.year));
  const ytd = c.trends.find((t) => t.slice === "all" && t.period === "YTD");
  const firstForecast = Math.min(...c.trends.filter((t) => t.forecast && t.year).map((t) => Number(t.year)));
  const line = (key: string): Series[] => SLICES.map((s) => ({ name: s.name, color: s.color, points: tr(s.id).map((t) => ({ x: String(t.year), y: t[key] ?? null })) }));
  const all = tr("all");

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "var(--space-8)" }}>
      {ytd && (
        <div className="grid-4">
          {[
            ["Vacancy", fmt(ytd.vacancy_rate, "pct"), `${fmt(ytd.vacancy_units, "int")} vacant units`],
            ["Asking rent / unit", fmt(ytd.market_rent, "usd"), `${fmt(ytd.rent_growth, "pct")} past 12 months · $${Number(ytd.market_rent_sf).toFixed(2)}/sf`],
            ["Under construction", fmt(ytd.under_constr_units, "int"), `${fmt(ytd.under_constr_units / ytd.inventory_units, "pct")} of ${fmt(ytd.inventory_units, "int")} units`],
            ["Market cap rate", fmt(ytd.market_cap_rate, "pct"), `${fmt(ytd.market_price_unit, "usd")} per unit · ${fmt(ytd.sales_volume, "usd")} YTD sales`],
          ].map(([l, v, sub]) => (
            <div className="card kpi" key={l}><div className="label">{l}</div><div className="value">{v}</div><div className="sub">{sub}</div></div>
          ))}
        </div>
      )}

      <section>
        <h3 className="lab-h3">Vacancy and rent by building class</h3>
        <span className="lab-gold-rule" style={{ margin: "var(--space-3) 0 var(--space-4)" }} />
        <div className="grid-2">
          <div className="card"><h4 className="lab-h4">Vacancy rate</h4><LineChart series={line("vacancy_rate")} format={pct} /></div>
          <div className="card"><h4 className="lab-h4">Market asking rent per unit</h4><LineChart series={line("market_rent")} format={usd} /></div>
          <div className="card"><h4 className="lab-h4">Asking rent growth, year over year</h4><LineChart series={line("rent_growth")} format={pct} /></div>
          <div className="card"><h4 className="lab-h4">Market cap rate</h4><LineChart series={line("market_cap_rate")} format={pct} /></div>
        </div>
        <p className="meta">Annual, {all[0]?.year}–{all[all.length - 1]?.year}. {Number.isFinite(firstForecast) ? `${firstForecast} onward is CoStar's forecast (${firstForecast} is a full-year estimate).` : ""}</p>
      </section>

      <section>
        <h3 className="lab-h3">Supply and demand</h3>
        <span className="lab-gold-rule" style={{ margin: "var(--space-3) 0 var(--space-4)" }} />
        <div className="grid-2">
          <div className="card">
            <h4 className="lab-h4">Net deliveries vs absorption (units)</h4>
            <LineChart series={[
              { name: "Net deliveries", color: "var(--cat-2)", points: all.map((t) => ({ x: String(t.year), y: t.inventory_growth })) },
              { name: "Absorption", color: "var(--cat-1)", points: all.map((t) => ({ x: String(t.year), y: t.absorption })) },
            ]} format={int} zeroBased />
          </div>
          <div className="card">
            <h4 className="lab-h4">Sales volume ($)</h4>
            <BarChart labels={all.filter((t) => t.sales_volume).map((t) => String(t.year))}
              series={[{ name: "Sales volume", color: "var(--cat-1)", points: all.map((t) => ({ x: String(t.year), y: t.sales_volume })) }]}
              format={(v) => `$${(v / 1e6).toFixed(0)}M`} />
          </div>
        </div>
        <TrendTable rows={all} />
      </section>

      <Submarkets title="Milwaukee submarkets" rows={c.submarkets.filter((s) => s.costar_market === COSTAR_MARKET)} showMapNo />

      <section>
        <h3 className="lab-h3">Under construction</h3>
        <span className="lab-gold-rule" style={{ margin: "var(--space-3) 0 var(--space-4)" }} />
        <div className="card" style={{ overflowX: "auto" }}>
          <table className="data">
            <thead><tr><th>Property</th><th style={{ textAlign: "left" }}>Address</th><th>Rating</th><th>Units</th><th>Stories</th><th>Start</th><th>Complete</th><th style={{ textAlign: "left" }}>Developer / owner</th></tr></thead>
            <tbody>
              {c.pipeline.map((p) => (
                <tr key={p.id}>
                  <td>{p.name}</td><td style={{ textAlign: "left" }}>{p.address}</td><td>{"★".repeat(Number(p.rating) || 0)}</td><td>{fmt(p.units, "int")}</td>
                  <td>{p.stories}</td><td>{p.start_date}</td><td>{p.completion}</td><td style={{ textAlign: "left" }}>{[p.developer, p.owner].filter(Boolean).join(" / ")}</td>
                </tr>
              ))}
              <tr className="total"><td>Total</td><td /><td /><td>{fmt(c.pipeline.reduce((s, p) => s + Number(p.units), 0), "int")}</td><td colSpan={4} /></tr>
            </tbody>
          </table>
        </div>
        <p className="meta">Pins for these projects appear on the Submarkets map once geocoded (Data page → “Geocode pipeline”).</p>
      </section>

      <WisconsinTable rows={c.submarkets} />
      <p className="meta">Source: CoStar Group, Milwaukee multifamily market report and submarket export, {c.submarkets_as_of}. Licensed data; do not redistribute.</p>
    </div>
  );
}

function TrendTable({ rows }: { rows: any[] }) {
  const cols: Col[] = [
    { key: "inventory_units", label: "Inventory", f: "int" }, { key: "inventory_growth", label: "Net deliv.", f: "int" }, { key: "absorption", label: "Absorption", f: "int" },
    { key: "vacancy_rate", label: "Vacancy", f: "pct" }, { key: "market_rent", label: "Rent / unit", f: "usd" }, { key: "rent_growth", label: "Rent growth", f: "pct" },
    { key: "effective_rent", label: "Effective", f: "usd" }, { key: "sales_volume", label: "Sales vol.", f: "usd" }, { key: "market_price_unit", label: "Price / unit", f: "usd" },
    { key: "market_cap_rate", label: "Cap rate", f: "pct" }, { key: "under_constr_units", label: "Under constr.", f: "int" },
  ];
  return (
    <details className="card" style={{ marginTop: "var(--space-4)", overflowX: "auto" }}>
      <summary className="lab-h4" style={{ cursor: "pointer" }}>Annual table</summary>
      <table className="data" style={{ marginTop: 8 }}>
        <thead><tr><th>Year</th>{cols.map((c) => <th key={c.key}>{c.label}</th>)}</tr></thead>
        <tbody>
          {[...rows].reverse().map((r) => (
            <tr key={r.period}><td>{r.period}{r.forecast ? " (f)" : ""}</td>{cols.map((c) => <td key={c.key}>{fmt(r[c.key], c.f)}</td>)}</tr>
          ))}
        </tbody>
      </table>
    </details>
  );
}

function Submarkets({ title, rows, showMapNo }: { title: string; rows: CostarSubmarket[]; showMapNo?: boolean }) {
  const [sort, setSort] = useState<{ key: string; dir: 1 | -1 }>({ key: "inventory_units", dir: -1 });
  const sorted = useMemo(() => [...rows].sort((a, b) => (Number(a[sort.key] ?? -Infinity) - Number(b[sort.key] ?? -Infinity)) * sort.dir), [rows, sort]);
  const th = (c: Col) => (
    <th key={c.key} style={{ cursor: "pointer" }} onClick={() => setSort((s) => ({ key: c.key, dir: s.key === c.key ? (-s.dir as 1 | -1) : -1 }))}>
      {c.label}{sort.key === c.key ? (sort.dir < 0 ? " ▼" : " ▲") : ""}
    </th>
  );
  return (
    <section>
      <h3 className="lab-h3">{title}</h3>
      <span className="lab-gold-rule" style={{ margin: "var(--space-3) 0 var(--space-4)" }} />
      <div className="card" style={{ overflowX: "auto" }}>
        <table className="data">
          <thead><tr>{showMapNo && <th>#</th>}<th>Submarket</th>{SUB_COLS.map(th)}</tr></thead>
          <tbody>
            {sorted.map((r) => (
              <tr key={r.costar_market + r.submarket}>
                {showMapNo && <td className="muted">{r.map_no ?? ""}</td>}
                <td>{r.submarket}</td>
                {SUB_COLS.map((c) => <td key={c.key}>{fmt(r[c.key], c.f)}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function WisconsinTable({ rows }: { rows: CostarSubmarket[] }) {
  const markets = useMemo(() => {
    const by = new Map<string, CostarSubmarket[]>();
    for (const r of rows) by.set(r.costar_market, [...(by.get(r.costar_market) ?? []), r]);
    return [...by.entries()].map(([m, rs]) => {
      const inv = rs.reduce((s, r) => s + Number(r.inventory_units ?? 0), 0);
      const w = (k: string) => rs.reduce((s, r) => s + Number(r[k] ?? 0) * Number(r.inventory_units ?? 0), 0) / (inv || 1);
      return { costar_market: m, submarket: `${m.replace(/ USA$/, "")} (${rs.length} submarkets in export)`, inventory_units: inv,
        vacancy_rate: w("vacancy_rate"), stabilized_vacancy: w("stabilized_vacancy"), asking_rent: w("asking_rent"), rent_growth: w("rent_growth"),
        absorption_12mo: rs.reduce((s, r) => s + Number(r.absorption_12mo ?? 0), 0), delivered_12mo: rs.reduce((s, r) => s + Number(r.delivered_12mo ?? 0), 0),
        under_constr_units: rs.reduce((s, r) => s + Number(r.under_constr_units ?? 0), 0), sale_price_unit: w("sale_price_unit"), cap_rate: w("cap_rate"),
        under_constr_pct: rs.reduce((s, r) => s + Number(r.under_constr_units ?? 0), 0) / (inv || 1), map_no: null } as CostarSubmarket;
    });
  }, [rows]);
  const [market, setMarket] = useState("");
  if (markets.length < 2) return null;
  return (
    <>
      <Submarkets title="Wisconsin and nearby markets" rows={markets} />
      <p className="meta" style={{ marginTop: -16 }}>Totals cover only the submarkets included in the CoStar export (inventory-weighted). Pick a market for its submarkets:</p>
      <select value={market} onChange={(e) => setMarket(e.target.value)} style={{ maxWidth: 320 }}>
        <option value="">Choose a market…</option>
        {markets.map((m) => <option key={m.costar_market} value={m.costar_market}>{m.costar_market}</option>)}
      </select>
      {market && <Submarkets title={market} rows={rows.filter((r) => r.costar_market === market)} />}
    </>
  );
}
