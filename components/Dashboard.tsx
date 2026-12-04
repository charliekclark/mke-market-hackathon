"use client";
import Link from "next/link";
import { BarChart, LineChart } from "@/components/Charts";
import { fmt } from "@/lib/metrics";
import type { MarketSummary } from "@/lib/data";

const usd = (v: number) => fmt(v, "usd");
const pct = (v: number) => fmt(v, "pct");
const int = (v: number) => fmt(v, "int");
const monthLabel = (iso: string) => new Date(iso + "T00:00:00Z").toLocaleDateString("en-US", { month: "short", year: "2-digit", timeZone: "UTC" });
const COUNTY_COLORS = ["var(--chart-1)", "var(--chart-2)", "var(--chart-3)", "var(--chart-4)"];

function Kpi({ label, value, sub, trend }: { label: string; value: string; sub?: string; trend?: number | null }) {
  return (
    <div className="card kpi">
      <div className="label">{label}</div>
      <div className="value">{value}</div>
      {sub && (
        <div className="sub">
          {trend != null && <span className={trend >= 0 ? "up" : "down"}>{trend >= 0 ? "▲" : "▼"} {fmt(Math.abs(trend), "pct")} </span>}
          {sub}
        </div>
      )}
    </div>
  );
}

export function Dashboard({ s }: { s: MarketSummary }) {
  const t = s.totals;
  const year = s.counties[0]?.year;
  const acsLabel = year ? `ACS ${year - 4}–${year}` : "ACS (not loaded)";

  const zm = s.zoriMetro;
  const zLast = zm[zm.length - 1];
  const z12 = zm.find((p) => zLast && p.month === shiftMonth(zLast.month, -12));
  const zYoy = zLast && z12 ? zLast.value / z12.value - 1 : null;

  const fmr2 = avg(s.fmr.map((f) => Number(f.br2)));
  const lausMonths = [...new Set(s.laus.map((l) => l.month))].sort();
  const lastMonth = lausMonths[lausMonths.length - 1];
  const lastLaus = s.laus.filter((l) => l.month === lastMonth);
  const lf = lastLaus.reduce((a, l) => a + Number(l.labor_force ?? 0), 0);
  const ur = lf ? lastLaus.reduce((a, l) => a + Number(l.unemployment_rate ?? 0) * Number(l.labor_force ?? 0), 0) / lf : null;

  const permitYears = [...new Set(s.permits.map((p) => p.year))].sort();
  const permitSum = (y: number, k: "units_1" | "units_2_4" | "units_5_plus") =>
    s.permits.filter((p) => p.year === y).reduce((a, p) => a + Number(p[k]), 0);
  const lastPermitYear = permitYears[permitYears.length - 1];
  const countyName = (fips: string) => s.counties.find((c) => c.geoid === fips)?.name?.split(",")[0] ?? fips;

  const nothing = !s.counties.length && !zm.length && !s.fmr.length;

  return (
    <>
      {nothing && (
        <div className="notice" style={{ marginBottom: "var(--space-4)" }}>
          <strong>No data loaded for {s.market.name} yet.</strong> Open the <Link href="/data">Data</Link> page to run the loaders.
        </div>
      )}

      <div className="grid-4">
        <Kpi label="Population" value={t.population ? int(t.population) : "—"} trend={t.population_growth_5yr} sub={t.population_growth_5yr != null ? `5-yr change · ${acsLabel}` : acsLabel} />
        <Kpi label="Median household income" value={t.median_hh_income ? usd(t.median_hh_income) : "—"} sub={`Household-weighted county medians · ${acsLabel}`} />
        <Kpi label="Zillow rent index (metro)" value={zLast ? usd(zLast.value) : "—"} trend={zYoy} sub={zLast ? `YoY · ZORI ${monthLabel(zLast.month)}` : "ZORI not loaded"} />
        <Kpi label="HUD fair market rent, 2BR" value={fmr2 ? usd(fmr2) : "—"} sub={s.fmr[0] ? `FY${s.fmr[0].year} · avg of ${s.fmr.length} counties` : "FMR not loaded"} />
        <Kpi label="Renter-occupied share" value={t.renter_share != null ? pct(t.renter_share) : "—"} sub={acsLabel} />
        <Kpi label="Median gross rent" value={t.median_gross_rent ? usd(t.median_gross_rent) : "—"} sub={`Rent-burdened: ${t.rent_burden_share != null ? pct(t.rent_burden_share) : "—"} · ${acsLabel}`} />
        <Kpi label="Unemployment rate" value={ur != null ? pct(ur) : "—"} sub={lastMonth ? `BLS LAUS · ${monthLabel(lastMonth)}, not seasonally adj.` : "LAUS not loaded"} />
        <Kpi label="Units permitted" value={lastPermitYear ? int(permitSum(lastPermitYear, "units_1") + permitSum(lastPermitYear, "units_2_4") + permitSum(lastPermitYear, "units_5_plus")) : "—"}
          sub={lastPermitYear ? `${lastPermitYear} · ${int(permitSum(lastPermitYear, "units_5_plus"))} in 5+ unit buildings` : "Permits not loaded"} />
      </div>

      <div className="grid-2 section">
        <div className="card">
          <h4 className="lab-h4">Zillow observed rent index</h4>
          <div className="meta" style={{ marginBottom: 8 }}>{s.market.zillow_metro ?? "Metro"} · all homes, smoothed, monthly</div>
          <LineChart series={[{ name: "ZORI", color: "var(--cat-1)", points: zm.map((p) => ({ x: p.month, y: Number(p.value) })) }]} format={usd} xFormat={monthLabel} />
        </div>
        <div className="card">
          <h4 className="lab-h4">Residential units permitted</h4>
          <div className="meta" style={{ marginBottom: 8 }}>Census Building Permits Survey · all counties in market</div>
          <BarChart
            labels={permitYears.map(String)}
            series={[
              { name: "1 unit", color: "var(--cat-3)", points: permitYears.map((y) => ({ x: String(y), y: permitSum(y, "units_1") })) },
              { name: "2–4 units", color: "var(--cat-2)", points: permitYears.map((y) => ({ x: String(y), y: permitSum(y, "units_2_4") })) },
              { name: "5+ units", color: "var(--cat-1)", points: permitYears.map((y) => ({ x: String(y), y: permitSum(y, "units_5_plus") })) },
            ]}
            format={int}
          />
        </div>
        <div className="card">
          <h4 className="lab-h4">Unemployment rate by county</h4>
          <div className="meta" style={{ marginBottom: 8 }}>BLS LAUS · monthly, not seasonally adjusted</div>
          <LineChart
            zeroBased
            series={s.counties.map((c) => c.geoid).filter((f) => s.laus.some((l) => l.geoid === f)).slice(0, 4).map((f, i) => ({
              name: countyName(f), color: COUNTY_COLORS[i],
              points: s.laus.filter((l) => l.geoid === f && l.month >= (lausMonths[lausMonths.length - 60] ?? "")).map((l) => ({ x: l.month, y: l.unemployment_rate })),
            }))}
            format={pct}
            xFormat={monthLabel}
          />
        </div>
        <div className="card">
          <h4 className="lab-h4">HUD fair market rents</h4>
          <div className="meta" style={{ marginBottom: 8 }}>{s.fmr[0] ? `FY${s.fmr[0].year} · 40th percentile gross rent` : "Add HUD_API_TOKEN, then load FMR on the Data page"}</div>
          {s.fmr.length ? (
            <table className="data">
              <thead><tr><th>County / area</th><th>Studio</th><th>1BR</th><th>2BR</th><th>3BR</th><th>4BR</th></tr></thead>
              <tbody>
                {s.fmr.map((f) => (
                  <tr key={f.county_fips}>
                    <td title={f.area_name}>{countyName(f.county_fips)}</td>
                    <td>{usd(f.efficiency)}</td><td>{usd(f.br1)}</td><td>{usd(f.br2)}</td><td>{usd(f.br3)}</td><td>{usd(f.br4)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : <div className="empty">No data loaded yet.</div>}
        </div>
      </div>

      <div className="section">
        <h3 className="lab-h3">County comparison</h3>
        <span className="lab-gold-rule" />
        <div className="card" style={{ overflowX: "auto" }}>
          {s.counties.length ? (
            <table className="data">
              <thead>
                <tr><th>County</th><th>Population</th><th>5-yr chg</th><th>Med. HH income</th><th>Med. rent</th><th>Med. value</th><th>Renter %</th><th>Vacancy</th><th>5+ unit bldgs</th><th>Built 2010+</th></tr>
              </thead>
              <tbody>
                {s.counties.map((c) => (
                  <tr key={c.geoid}>
                    <td>{c.name.split(",")[0]}</td>
                    <td>{int(c.population!)}</td>
                    <td>{c.population && c.population_prior ? pct(c.population / c.population_prior - 1) : "—"}</td>
                    <td>{usd(c.median_hh_income)}</td><td>{usd(c.median_gross_rent)}</td><td>{usd(c.median_home_value)}</td>
                    <td>{pct(c.renter_share)}</td><td>{pct(c.vacancy_rate)}</td><td>{pct(c.multifamily_share)}</td><td>{pct(c.built_2010_plus_share)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : <div className="empty">ACS not loaded.</div>}
          <div className="meta" style={{ marginTop: 8 }}>{acsLabel} 5-year estimates. Hover the map for tract-level detail.</div>
        </div>
      </div>

      <div className="grid-2 section">
        <div>
          <h3 className="lab-h3">Rents by ZIP</h3>
          <span className="lab-gold-rule" style={{ marginLeft: 0 }} />
          <div className="card" style={{ maxHeight: 420, overflowY: "auto" }}>
            {s.zoriZips.length ? (
              <table className="data">
                <thead><tr><th>ZIP</th><th>City</th><th>ZORI</th><th>YoY</th></tr></thead>
                <tbody>
                  {s.zoriZips.map((z) => (
                    <tr key={z.region}>
                      <td>{z.region}</td><td>{z.city}</td><td>{usd(z.value)}</td>
                      <td>{z.value_12m_ago ? pct(z.value / z.value_12m_ago - 1) : "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : <div className="empty">ZORI not loaded.</div>}
          </div>
        </div>
        <div>
          <h3 className="lab-h3">Zillow home value index</h3>
          <span className="lab-gold-rule" style={{ margin: "12px 0 16px" }} />
          <div className="card">
            <div className="meta" style={{ marginBottom: 8 }}>{s.market.zillow_metro ?? "Metro"} · ZHVI, mid-tier homes, smoothed, seasonally adjusted</div>
            {s.zhviMetro.length ? (
              <LineChart series={[{ name: "ZHVI", color: "var(--chart-1)", points: s.zhviMetro.map((p) => ({ x: p.month, y: Number(p.value) })) }]} format={usd} xFormat={monthLabel} />
            ) : <div className="empty">Zillow not loaded.</div>}
          </div>
        </div>
      </div>
    </>
  );
}

function avg(v: number[]) {
  const x = v.filter((n) => Number.isFinite(n) && n > 0);
  return x.length ? x.reduce((a, b) => a + b, 0) / x.length : null;
}
function shiftMonth(iso: string, n: number) {
  const d = new Date(iso + "T00:00:00Z");
  d.setUTCMonth(d.getUTCMonth() + n);
  return d.toISOString().slice(0, 10);
}
