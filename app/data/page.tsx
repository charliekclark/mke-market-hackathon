import { supabase, getMarkets } from "@/lib/supabase";
import { IngestPanel } from "@/components/IngestPanel";
import { CostarUpload } from "@/components/CostarUpload";

export const dynamic = "force-dynamic";

const SOURCES = [
  { id: "acs", name: "Census ACS 5-year", detail: "Population, income, rent, home value, tenure, vacancy, structure type, year built, education, unemployment, poverty, rent burden, commute — by county, municipality (county subdivision) and tract.", cadence: "Annual (December)", key: "Optional CENSUS_API_KEY", url: "https://www.census.gov/programs-surveys/acs" },
  { id: "boundaries", name: "Census TIGERweb boundaries", detail: "Municipality and census tract polygons for the map (ZIP polygons load with Zillow). Run after ACS.", cadence: "Annual", key: "None", url: "https://tigerweb.geo.census.gov" },
  { id: "zillow", name: "Zillow ZORI + ZHVI", detail: "Monthly asking-rent index (ZORI) and home value index (ZHVI) by metro, city and ZIP, last 6 years. Cities are matched to municipalities by name; needs ACS first.", cadence: "Monthly", key: "None", url: "https://www.zillow.com/research/data/" },
  { id: "permits", name: "Census Building Permits Survey", detail: "Annual residential units permitted by county and municipality, split 1 / 2–4 / 5+ units.", cadence: "Annual", key: "None", url: "https://www.census.gov/construction/bps/" },
  { id: "laus", name: "BLS Local Area Unemployment", detail: "Monthly unemployment rate and labor force for counties and for cities of 25,000+, last 10 years.", cadence: "Monthly", key: "Optional BLS_API_KEY", url: "https://www.bls.gov/lau/" },
  { id: "pipeline", name: "Geocode CoStar pipeline", detail: "Places CoStar's under-construction projects on the map (Mapbox geocoding). Run after loading a CoStar report.", cadence: "With each CoStar report", key: "Mapbox token", url: "https://docs.mapbox.com/api/search/geocoding/" },
  { id: "fmr", name: "HUD Fair Market Rents", detail: "Studio–4BR FMRs by county, the 40th-percentile gross rent HUD uses for vouchers.", cadence: "Annual (October FY)", key: "HUD_API_TOKEN (free)", url: "https://www.huduser.gov/portal/datasets/fmr.html" },
];

export default async function Page() {
  const markets = await getMarkets();
  const { data: runs } = await supabase.from("ingest_runs").select("*").order("created_at", { ascending: false }).limit(40);
  return (
    <div className="page">
      <div className="page-head">
        <p className="lab-eyebrow">Data</p>
        <h2 className="lab-h2" style={{ marginTop: 8 }}>Data sources</h2>
        <span className="lab-gold-rule" />
        <p className="lab-lead lab-muted">Public sources are cached in Supabase and refreshed on a schedule; CoStar figures come from licensed exports uploaded below.</p>
      </div>

      <div className="card" style={{ overflowX: "auto" }}>
        <table className="data">
          <thead><tr><th>Source</th><th style={{ textAlign: "left" }}>What it adds</th><th>Updates</th><th>Key</th></tr></thead>
          <tbody>
            {SOURCES.map((s) => (
              <tr key={s.id}>
                <td><a href={s.url} target="_blank" rel="noreferrer">{s.name}</a></td>
                <td style={{ textAlign: "left", whiteSpace: "normal" }}>{s.detail}</td>
                <td>{s.cadence}</td><td>{s.key}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="section">
        <h3 className="lab-h3">Load data</h3>
        <span className="lab-gold-rule" style={{ marginLeft: 0 }} />
        <IngestPanel markets={markets.map((m) => ({ id: m.id, name: m.name }))} sources={SOURCES.map((s) => ({ id: s.id, name: s.name }))} />
      </div>

      <div className="section">
        <h3 className="lab-h3">CoStar (licensed)</h3>
        <span className="lab-gold-rule" style={{ marginLeft: 0 }} />
        <p className="muted">CoStar submarket exports feed the Market report page and the CoStar metrics on the map. The data stays in a locked table that only the server can read.</p>
        <CostarUpload />
      </div>

      <div className="section">
        <h3 className="lab-h3">Recent loads</h3>
        <span className="lab-gold-rule" style={{ marginLeft: 0 }} />
        <div className="card" style={{ overflowX: "auto" }}>
          {runs?.length ? (
            <table className="data">
              <thead><tr><th>When (UTC)</th><th>Source</th><th>Market</th><th>Status</th><th>Rows</th><th style={{ textAlign: "left" }}>Detail</th></tr></thead>
              <tbody>
                {runs.map((r: any) => (
                  <tr key={r.id}>
                    <td>{new Date(r.created_at).toISOString().slice(0, 16).replace("T", " ")}</td>
                    <td>{r.source}</td><td>{r.market_id}</td>
                    <td style={{ color: r.status === "ok" ? "var(--green-ink)" : "#a5432b", fontWeight: 700 }}>{r.status}</td>
                    <td>{r.rows}</td>
                    <td style={{ textAlign: "left", whiteSpace: "normal", maxWidth: 480 }}>{r.message}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : <div className="empty">Nothing loaded yet.</div>}
        </div>
      </div>

      <div className="section notice">
        <strong>Next sources:</strong> broker market reports (Cushman &amp; Wakefield, CBRE, Colliers quarterly PDFs, read by Claude into
        vacancy, asking rent and absorption by submarket), listing-level asking rents and availability (RentCast API or your own comp surveys;
        Apartments.com&apos;s terms do not allow scraping), county and city zoning GIS, FEMA flood and Opportunity Zone overlays.
      </div>
    </div>
  );
}
