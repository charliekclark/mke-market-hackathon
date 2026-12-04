import { getCostar } from "@/lib/costar";
import { rpc, supabase, type Market } from "@/lib/supabase";
import { centroid } from "@/lib/geo";
import { parseMuniName } from "@/lib/names";

/**
 * Pulls free public data for one market and writes it to Supabase.
 * Runs server-side on Vercel (the browser never sees the ingest secret).
 * Grain: counties, census tracts and municipalities (county subdivisions: cities, villages, towns).
 */

export const SOURCES = ["acs", "boundaries", "zillow", "permits", "laus", "fmr", "pipeline"] as const;
export type Source = (typeof SOURCES)[number];
type Level = "tract" | "county" | "cousub";

const UA = { "User-Agent": "mke-market-map/0.1 (research prototype)" };

async function getJSON<T = any>(url: string, init?: RequestInit): Promise<T> {
  const r = await fetch(url, { ...init, headers: { ...UA, ...(init?.headers ?? {}) }, cache: "no-store" });
  const body = await r.text();
  const where = new URL(url);
  const safe = `${where.host}${where.pathname}`; // never echo query strings (they can hold keys)
  if (!r.ok) throw new Error(`${r.status} ${r.statusText} from ${safe}: ${strip(body)}`);
  try {
    return JSON.parse(body) as T;
  } catch {
    throw new Error(`Non-JSON response (${r.status}) from ${safe}: ${strip(body)}`);
  }
}

function strip(html: string) {
  return html.replace(/<style[\s\S]*?<\/style>|<script[\s\S]*?<\/script>/gi, " ").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().slice(0, 400);
}

async function getText(url: string): Promise<string> {
  const r = await fetch(url, { headers: UA, cache: "no-store" });
  if (!r.ok) throw new Error(`${r.status} ${r.statusText} from ${url}`);
  return r.text();
}

/** Stream a large CSV line by line (Zillow city files are ~100 MB). */
async function eachLine(url: string, cb: (line: string, n: number) => void) {
  const r = await fetch(url, { headers: UA, cache: "no-store" });
  if (!r.ok || !r.body) throw new Error(`${r.status} ${r.statusText} from ${url}`);
  const reader = r.body.getReader();
  const dec = new TextDecoder();
  let buf = "", n = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let i: number;
    while ((i = buf.indexOf("\n")) >= 0) {
      cb(buf.slice(0, i).replace(/\r$/, ""), n++);
      buf = buf.slice(i + 1);
    }
  }
  if (buf) cb(buf, n);
}

async function write(table: string, market: string, rows: object[], filter?: string): Promise<number> {
  let n = 0;
  const size = table === "zcta_geo" ? 75 : 1000;
  for (let i = 0; i < Math.max(rows.length, 1); i += size) {
    n += await rpc<number>("ingest_rows", {
      p_table: table, p_market: market, p_rows: rows.slice(i, i + size), p_replace: i === 0, p_where: filter ?? null,
    });
  }
  return n;
}

// ---------------------------------------------------------------- municipality names
export type Muni = { geoid: string; name: string; base: string; kind: string; county: string; population: number };

const norm = (s: string) => s.toLowerCase().replace(/^st\.?\s/, "saint ").replace(/[^a-z0-9]+/g, " ").trim();

async function munis(m: Market): Promise<Muni[]> {
  const { data, error } = await supabase.from("acs_geo").select("geoid,name,population").eq("market_id", m.id).eq("level", "cousub");
  if (error) throw error;
  return (data ?? []).filter((r: any) => r.name).map((r: any) => ({ geoid: r.geoid, name: r.name, population: Number(r.population ?? 0), ...parseMuniName(r.name) }));
}

/** Match a city name (and optional county) to a municipality, preferring cities/villages and larger places. */
function matcher(list: Muni[]) {
  const rank = (x: Muni) => (x.kind === "town" ? 0 : 1) * 1e9 + x.population;
  return (name: string, county?: string) => {
    const hits = list.filter((x) => norm(x.base) === norm(name));
    if (!hits.length) return null;
    const inCounty = county ? hits.filter((x) => norm(x.county) === norm(county)) : [];
    return (inCounty.length ? inCounty : hits).sort((a, b) => rank(b) - rank(a))[0];
  };
}
// Latest ACS 5-year vintage on api.census.gov (2020-2024 released Dec 2025). Bump when 2021-2025 ships.
export const ACS_YEAR = Number(process.env.ACS_YEAR ?? 2024);

// ---------------------------------------------------------------- Census ACS 5-year
const ACS_VARS = [
  "B01003_001E", "B11001_001E", "B01002_001E", "B19013_001E", "B19301_001E", "B25064_001E", "B25077_001E",
  "B25002_001E", "B25002_003E", "B25003_001E", "B25003_003E",
  "B25024_001E", "B25024_006E", "B25024_007E", "B25024_008E", "B25024_009E",
  "B25034_001E", "B25034_002E", "B25034_003E",
  "B15003_001E", "B15003_022E", "B15003_023E", "B15003_024E", "B15003_025E",
  "B23025_003E", "B23025_005E", "B17001_001E", "B17001_002E",
  "B25070_001E", "B25070_007E", "B25070_008E", "B25070_009E", "B25070_010E", "B25070_011E",
  "B08013_001E", "B08303_001E",
];

type AcsRow = Record<string, string | number | null> & { geoid: string; NAME: string };

/** Official Census API (needs CENSUS_API_KEY since 2026). */
async function censusApi(year: number, vars: string[], forClause: string, inClause: string): Promise<AcsRow[]> {
  const url = `https://api.census.gov/data/${year}/acs/acs5?get=NAME,${vars.join(",")}&for=${forClause}&in=${inClause}&key=${process.env.CENSUS_API_KEY}`;
  const rows = await getJSON<string[][]>(url);
  const [head, ...body] = rows;
  return body.map((r) => {
    const o: any = Object.fromEntries(head.map((h, i) => [h, r[i]]));
    o.geoid = `${o.state}${o.county ?? ""}${o.tract ?? ""}${o["county subdivision"] ?? ""}`;
    return o;
  });
}

/** Census Reporter (keyless mirror of the same ACS tables). Returns rows keyed like the Census API (B01003_001E). */
async function censusReporter(release: string, vars: string[], geoIds: string): Promise<{ rows: AcsRow[]; release: { id: string; years: string } }> {
  const tables = [...new Set(vars.map((v) => v.slice(0, 6)))];
  const merged = new Map<string, AcsRow>();
  let rel = { id: release, years: "" };
  const fetchChunk = async (chunk: string[]) => {
    const url = `https://api.censusreporter.org/1.0/data/show/${release}?table_ids=${chunk.join(",")}&geo_ids=${encodeURIComponent(geoIds)}`;
    const j = await getJSON<any>(url);
    if (j.error) throw new Error(`Census Reporter: ${j.error}`);
    rel = { id: j.release?.id ?? release, years: j.release?.years ?? "" };
    for (const [gid, tbls] of Object.entries<any>(j.data)) {
      const geoid = gid.split("US")[1];
      const row: AcsRow = merged.get(geoid) ?? ({ geoid, NAME: j.geography?.[gid]?.name ?? gid } as AcsRow);
      for (const v of vars) {
        const t = v.slice(0, 6);
        const col = `${t}${v.slice(7, 10)}`;
        if (tbls[t]) row[v] = tbls[t].estimate?.[col] ?? null;
      }
      merged.set(geoid, row);
    }
  };
  for (let i = 0; i < tables.length; i += 4) {
    const chunk = tables.slice(i, i + 4);
    try {
      await fetchChunk(chunk);
    } catch (e) {
      // Retry one table at a time so a single unavailable table doesn't sink the rest.
      for (const t of chunk) {
        try { await fetchChunk([t]); } catch { skipped.add(t); }
      }
      if (chunk.every((t) => skipped.has(t)) && i === 0) throw e;
    }
  }
  return { rows: [...merged.values()], release: rel };
}

const useCensusApi = () => !!process.env.CENSUS_API_KEY;
const skipped = new Set<string>(); // tables Census Reporter could not serve in the current run

/** Tract + county ACS rows for a market, plus the ACS end year actually used. */
async function fetchAcs(m: Market, vars: string[], level: Level, year: number | "latest"): Promise<{ rows: AcsRow[]; year: number }> {
  if (useCensusApi()) {
    const y = year === "latest" ? ACS_YEAR : year;
    const counties = m.county_fips.join(",");
    const rows = level === "tract"
      ? await censusApi(y, vars, "tract:*", `state:${m.state_fips}&in=county:${counties}`)
      : level === "cousub"
      ? await censusApi(y, vars, "county%20subdivision:*", `state:${m.state_fips}&in=county:${counties}`)
      : await censusApi(y, vars, `county:${counties}`, `state:${m.state_fips}`);
    return { rows, year: y };
  }
  // One county at a time; if a vintage lacks a county/table combination, step back a year.
  const all: AcsRow[] = [];
  let latestYear = 0;
  for (const c of m.county_fips) {
    const geoIds = level === "tract" ? `140|05000US${m.state_fips}${c}` : level === "cousub" ? `060|05000US${m.state_fips}${c}` : `05000US${m.state_fips}${c}`;
    const releases = year === "latest" ? ["latest"] : [`acs${year}_5yr`];
    let lastErr: unknown;
    for (const release of releases) {
      try {
        const { rows, release: rel } = await censusReporter(release, vars, geoIds);
        const y = Number(rel.years.split("-")[1] ?? rel.id.match(/acs(\d{4})/)?.[1]);
        for (const r of rows) r.__year = y;
        all.push(...rows);
        latestYear = Math.max(latestYear, y);
        lastErr = null;
        break;
      } catch (e) { lastErr = e; }
    }
    if (lastErr) throw lastErr;
  }
  const rows = all;
  const y = latestYear;
  return { rows, year: y };
}

const num = (v: string | undefined) => {
  if (v === undefined || v === null || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) && n > -100000000 ? n : null; // Census uses -666666666 etc. for N/A
};
const ratio = (a: number | null, b: number | null) => (a !== null && b ? a / b : null);
const sum = (...v: (number | null)[]) => (v.some((x) => x === null) ? null : (v as number[]).reduce((s, x) => s + x, 0));

function deriveAcs(r: AcsRow) {
  const county_fips = String(r.geoid).slice(2, 5);
  const g = (k: string) => num(r[k] === null || r[k] === undefined ? undefined : String(r[k]));
  const burdenBase = g("B25070_001E") !== null && g("B25070_011E") !== null ? g("B25070_001E")! - g("B25070_011E")! : null;
  return {
    name: String(r.NAME),
    county_fips,
    population: g("B01003_001E"),
    households: g("B11001_001E"),
    median_age: g("B01002_001E"),
    median_hh_income: g("B19013_001E"),
    per_capita_income: g("B19301_001E"),
    median_gross_rent: g("B25064_001E"),
    median_home_value: g("B25077_001E"),
    total_units: g("B25002_001E"),
    vacancy_rate: ratio(g("B25002_003E"), g("B25002_001E")),
    renter_share: ratio(g("B25003_003E"), g("B25003_001E")),
    multifamily_share: ratio(sum(g("B25024_006E"), g("B25024_007E"), g("B25024_008E"), g("B25024_009E")), g("B25024_001E")),
    built_2010_plus_share: ratio(sum(g("B25034_002E"), g("B25034_003E")), g("B25034_001E")),
    bachelors_plus_share: ratio(sum(g("B15003_022E"), g("B15003_023E"), g("B15003_024E"), g("B15003_025E")), g("B15003_001E")),
    unemployment_rate: ratio(g("B23025_005E"), g("B23025_003E")),
    poverty_rate: ratio(g("B17001_002E"), g("B17001_001E")),
    rent_burden_share: ratio(sum(g("B25070_007E"), g("B25070_008E"), g("B25070_009E"), g("B25070_010E")), burdenBase),
    mean_commute_min: ratio(g("B08013_001E"), g("B08303_001E")),
  };
}

const COUSUB_UNDEFINED = /00000$/; // "County subdivisions not defined"

async function ingestAcs(m: Market) {
  skipped.clear();
  const tracts = await fetchAcs(m, ACS_VARS, "tract", "latest");
  const cty = await fetchAcs(m, ACS_VARS, "county", "latest");
  const subs = await fetchAcs(m, ACS_VARS, "cousub", "latest");
  const year = cty.year;
  const prior = new Map<string, number | null>();
  for (const level of ["county", "cousub"] as const) {
    try {
      const p = await fetchAcs(m, ["B01003_001E"], level, year - 5);
      for (const r of p.rows) prior.set(`${level}|${r.geoid}`, num(String(r.B01003_001E)));
    } catch { /* prior vintage unavailable: growth shows as blank */ }
  }
  const rows = [
    ...tracts.rows.map((t) => ({ geoid: t.geoid, level: "tract", market_id: m.id, year: Number(t.__year ?? year), ...deriveAcs(t) })),
    ...cty.rows.map((c) => ({ geoid: c.geoid, level: "county", market_id: m.id, year: Number(c.__year ?? year), ...deriveAcs(c), population_prior: prior.get(`county|${c.geoid}`) ?? null })),
    ...subs.rows.filter((c) => !COUSUB_UNDEFINED.test(c.geoid)).map((c) => ({
      geoid: c.geoid, level: "cousub", market_id: m.id, year: Number(c.__year ?? year), ...deriveAcs(c), population_prior: prior.get(`cousub|${c.geoid}`) ?? null,
    })),
  ];
  let n = 0;
  for (let i = 0; i < rows.length; i += 200) n += await rpc<number>("upsert_acs", { p_market: m.id, p_rows: rows.slice(i, i + 200) });
  const via = useCensusApi() ? "Census API" : "Census Reporter";
  const skip = skipped.size ? `; tables unavailable for some areas: ${[...skipped].join(", ")}` : "";
  return { rows: n, message: `ACS ${year - 4}-${year} 5-yr via ${via}: ${tracts.rows.length} tracts, ${cty.rows.length} counties, ${rows.filter((r) => r.level === "cousub").length} municipalities${skip}` };
}

// ---------------------------------------------------------------- TIGERweb boundaries (tracts + municipalities)
const TIGER = "https://tigerweb.geo.census.gov/arcgis/rest/services/TIGERweb";

async function findLayer(service: string, pattern: RegExp): Promise<string> {
  const meta = await getJSON<{ layers: { id: number; name: string }[] }>(`${TIGER}/${service}/MapServer?f=json`);
  const hits = meta.layers.filter((l) => pattern.test(l.name));
  if (!hits.length) throw new Error(`No layer matching ${pattern} in ${service}: ${meta.layers.map((l) => l.name).join(", ")}`);
  return `${TIGER}/${service}/MapServer/${hits[hits.length - 1].id}`;
}

async function queryGeojson(layerUrl: string, where: string, outFields = "GEOID") {
  const features: any[] = [];
  const page = 400;
  for (let offset = 0; offset < 20000; offset += page) {
    const qs = new URLSearchParams({
      where, outFields, returnGeometry: "true", outSR: "4326", f: "geojson",
      maxAllowableOffset: "0.0002", geometryPrecision: "5", resultOffset: String(offset), resultRecordCount: String(page),
    });
    const fc = await getJSON<{ features: any[] }>(`${layerUrl}/query?${qs}`);
    features.push(...(fc.features ?? []));
    if (!fc.features || fc.features.length < page) break;
  }
  return features;
}

async function setGeometry(m: Market, level: "tract" | "cousub", feats: any[]) {
  const rows = feats
    .filter((f) => !COUSUB_UNDEFINED.test(String(f.properties.GEOID)) || level === "tract")
    .map((f) => ({ geoid: String(f.properties.GEOID), name: f.properties.NAME ?? null, geometry: f.geometry, ...centroid(f.geometry) }));
  let n = 0;
  for (let i = 0; i < rows.length; i += 60) n += await rpc<number>("set_geometry", { p_market: m.id, p_level: level, p_year: ACS_YEAR, p_rows: rows.slice(i, i + 60) });
  return n;
}

async function ingestBoundaries(m: Market) {
  const where = `STATE='${m.state_fips}' AND COUNTY IN (${m.county_fips.map((c) => `'${c}'`).join(",")})`;
  const tractLayer = await findLayer("Tracts_Blocks", /^Census Tracts$/i);
  const subLayer = await findLayer("Places_CouSub_ConCity_SubMCD", /^County Subdivisions$/i);
  const t = await setGeometry(m, "tract", await queryGeojson(tractLayer, where));
  const s = await setGeometry(m, "cousub", await queryGeojson(subLayer, where, "GEOID,NAME"));
  return { rows: t + s, message: `TIGERweb: ${t} tract and ${s} municipality boundaries` };
}

async function ingestZcta(m: Market, zips: string[]) {
  if (!zips.length) return 0;
  const layer = await findLayer("PUMA_TAD_TAZ_UGA_ZCTA", /Zip Code Tabulation Areas/i);
  const feats: any[] = [];
  for (let i = 0; i < zips.length; i += 80) {
    const where = `GEOID IN (${zips.slice(i, i + 80).map((z) => `'${z}'`).join(",")})`;
    feats.push(...(await queryGeojson(layer, where)));
  }
  const rows = feats.map((f) => ({ zcta: String(f.properties.GEOID), market_id: m.id, geometry: f.geometry }));
  return write("zcta_geo", m.id, rows);
}

// ---------------------------------------------------------------- HUD Fair Market Rents
async function ingestFmr(m: Market) {
  const token = process.env.HUD_API_TOKEN;
  if (!token) throw new Error("HUD_API_TOKEN is not set (free at huduser.gov/hudapi/public/register)");
  const rows: object[] = [];
  for (const c of m.county_fips) {
    const entity = `${m.state_fips}${c}99999`;
    const res = await getJSON<any>(`https://www.huduser.gov/hudapi/public/fmr/data/${entity}`, { headers: { Authorization: `Bearer ${token}` } });
    const d = res.data;
    let b = d.basicdata;
    if (Array.isArray(b)) b = b.find((x: any) => /msa|metro/i.test(String(x.zip_code))) ?? b[0];
    rows.push({
      market_id: m.id, county_fips: `${m.state_fips}${c}`, area_name: d.area_name ?? d.county_name, year: Number(d.year),
      efficiency: b.Efficiency, br1: b["One-Bedroom"], br2: b["Two-Bedroom"], br3: b["Three-Bedroom"], br4: b["Four-Bedroom"],
    });
  }
  const n = await write("hud_fmr", m.id, rows);
  return { rows: n, message: `FMR FY${(rows[0] as any)?.year} for ${rows.length} counties` };
}

// ---------------------------------------------------------------- Zillow ZORI (rent) + ZHVI (home value)
const Z = "https://files.zillowstatic.com/research/public_csvs";
const ZILLOW_FILES = {
  zori: { zip: `${Z}/zori/Zip_zori_uc_sfrcondomfr_sm_month.csv`, city: `${Z}/zori/City_zori_uc_sfrcondomfr_sm_month.csv`, metro: `${Z}/zori/Metro_zori_uc_sfrcondomfr_sm_month.csv` },
  zhvi: { city: `${Z}/zhvi/City_zhvi_uc_sfrcondo_tier_0.33_0.67_sm_sa_month.csv`, metro: `${Z}/zhvi/Metro_zhvi_uc_sfrcondo_tier_0.33_0.67_sm_sa_month.csv` },
} as const;

function parseCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = "", q = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (q) {
      if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; }
      else if (ch === '"') q = false;
      else cur += ch;
    } else if (ch === '"') q = true;
    else if (ch === ",") { out.push(cur); cur = ""; }
    else cur += ch;
  }
  out.push(cur);
  return out;
}

const MONTHS_KEPT = 72;
const STATE_ABBR: Record<string, string> = { "55": "WI", "17": "IL", "04": "AZ", "15": "HI", "47": "TN", "06": "CA", "12": "FL", "27": "MN" };

/** Reads one Zillow file, keeping rows that `keep` accepts; returns tidy rows. */
async function readZillow(url: string, keep: (r: string[], col: (k: string) => number) => object | null) {
  let head: string[] = [];
  let dates: (readonly [string, number])[] = [];
  const rows: any[] = [];
  const col = (k: string) => head.indexOf(k);
  await eachLine(url, (line, n) => {
    if (!line) return;
    const r = parseCsvLine(line);
    if (n === 0) {
      head = r;
      dates = head.map((h, i) => [h, i] as const).filter(([h]) => /^\d{4}-\d{2}-\d{2}$/.test(h)).slice(-MONTHS_KEPT);
      return;
    }
    const base = keep(r, col);
    if (!base) return;
    for (const [d, i] of dates) if (r[i] !== "") rows.push({ ...base, month: d.slice(0, 7) + "-01", value: Number(r[i]) });
  });
  return rows;
}

async function ingestZillow(m: Market) {
  const st = STATE_ABBR[m.state_fips] ?? "";
  const list = await munis(m);
  if (!list.length) throw new Error("Load ACS first: municipalities are matched to Zillow cities by name");
  const counties = [...new Set(list.map((x) => x.county))];
  const match = matcher(list);
  const zips: string[] = [];
  const rows: object[] = [];
  const unmatched = new Set<string>();

  rows.push(...(await readZillow(ZILLOW_FILES.zori.zip, (r, c) => {
    if (r[c("State")] !== st || !counties.includes(r[c("CountyName")])) return null;
    const zip = r[c("RegionName")].padStart(5, "0");
    zips.push(zip);
    return { market_id: m.id, index: "zori", region_type: "zip", region: zip, city: r[c("City")], county: r[c("CountyName")] };
  })));

  for (const index of ["zori", "zhvi"] as const) {
    rows.push(...(await readZillow(ZILLOW_FILES[index].city, (r, c) => {
      if (r[c("State")] !== st || !counties.includes(r[c("CountyName")])) return null;
      const hit = match(r[c("RegionName")], r[c("CountyName")]);
      if (!hit) { unmatched.add(r[c("RegionName")]); return null; }
      return { market_id: m.id, index, region_type: "city", region: r[c("RegionID")], area_geoid: hit.geoid, city: r[c("RegionName")], county: r[c("CountyName")] };
    })));
    if (m.zillow_metro) {
      rows.push(...(await readZillow(ZILLOW_FILES[index].metro, (r, c) =>
        r[c("RegionName")] === m.zillow_metro ? { market_id: m.id, index, region_type: "metro", region: m.zillow_metro } : null)));
    }
  }
  const n = await write("zillow", m.id, rows);
  const g = await ingestZcta(m, [...new Set(zips)]);
  const cities = new Set(rows.filter((r: any) => r.region_type === "city").map((r: any) => r.area_geoid)).size;
  const miss = unmatched.size ? `; not matched: ${[...unmatched].slice(0, 12).join(", ")}` : "";
  return { rows: n + g, message: `Zillow ZORI + ZHVI: ${cities} municipalities, ${new Set(zips).size} ZIPs, metro "${m.zillow_metro}", ${g} ZIP boundaries${miss}` };
}

// ---------------------------------------------------------------- BLS LAUS (counties + cities of 25k+)
async function ingestLaus(m: Market) {
  const year = new Date().getUTCFullYear();
  const cities = (await munis(m)).filter((x) => x.kind !== "town" && x.population >= 25000);
  const series = new Map<string, { geoid: string; level: "county" | "cousub" }>();
  for (const c of m.county_fips) for (const ms of ["03", "06"]) series.set(`LAUCN${m.state_fips}${c}00000000${ms}`, { geoid: `${m.state_fips}${c}`, level: "county" });
  for (const x of cities) for (const ms of ["03", "06"]) series.set(`LAUCT${m.state_fips}${x.geoid.slice(5)}000000${ms}`, { geoid: x.geoid, level: "cousub" });
  const ids = [...series.keys()];
  const per = process.env.BLS_API_KEY ? 50 : 24;
  const byKey = new Map<string, any>();
  const missing: string[] = [];
  for (let i = 0; i < ids.length; i += per) {
    const body: Record<string, unknown> = { seriesid: ids.slice(i, i + per), startyear: String(year - 9), endyear: String(year) };
    if (process.env.BLS_API_KEY) body.registrationkey = process.env.BLS_API_KEY;
    const res = await getJSON<any>("https://api.bls.gov/publicAPI/v2/timeseries/data/", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
    });
    if (!res.Results?.series) throw new Error(`BLS: ${res.status} ${JSON.stringify(res.message)}`);
    for (const s of res.Results.series) {
      const meta = series.get(s.seriesID);
      if (!meta) continue;
      if (!s.data?.length) { missing.push(s.seriesID); continue; }
      const measure = s.seriesID.slice(-2);
      for (const p of s.data) {
        if (!/^M(0[1-9]|1[0-2])$/.test(p.period)) continue;
        const month = `${p.year}-${p.period.slice(1)}-01`;
        const k = `${meta.geoid}|${meta.level}|${month}`;
        const row = byKey.get(k) ?? { market_id: m.id, geoid: meta.geoid, level: meta.level, month, unemployment_rate: null, labor_force: null };
        const v = Number(p.value);
        if (measure === "03") row.unemployment_rate = Number.isFinite(v) ? v / 100 : null;
        else row.labor_force = Number.isFinite(v) ? v : null;
        byKey.set(k, row);
      }
    }
  }
  const rows = [...byKey.values()];
  const n = await write("laus", m.id, rows);
  const got = new Set(rows.filter((r) => r.level === "cousub").map((r) => r.geoid)).size;
  return { rows: n, message: `LAUS: ${m.county_fips.length} counties + ${got} of ${cities.length} cities over 25k, ${rows.length} area-months` };
}

// ---------------------------------------------------------------- Census Building Permits Survey (annual; counties + municipalities)
const BPS_REGION: Record<string, string> = { "55": "Midwest%20Region/mw", "17": "Midwest%20Region/mw", "27": "Midwest%20Region/mw", "04": "West%20Region/we", "06": "West%20Region/we", "15": "West%20Region/we", "12": "South%20Region/so", "47": "South%20Region/so" };

async function ingestPermits(m: Market) {
  const thisYear = new Date().getUTCFullYear();
  const rows: object[] = [];
  const years: number[] = [];
  const region = BPS_REGION[m.state_fips];
  const known = new Set((await munis(m)).map((x) => x.geoid));
  const n = (v: string) => (Number.isFinite(Number(v)) ? Number(v) : 0);
  for (let y = thisYear - 1; y >= thisYear - 10; y--) {
    let txt: string;
    try { txt = await getText(`https://www2.census.gov/econ/bps/County/co${y}a.txt`); } catch { continue; }
    years.push(y);
    for (const line of txt.split(/\r?\n/).slice(2)) {
      const c = line.split(",");
      if (c.length < 17) continue;
      const st = c[1].trim().padStart(2, "0"), co = c[2].trim().padStart(3, "0");
      if (st !== m.state_fips || !m.county_fips.includes(co)) continue;
      const u1 = n(c[7]), u2 = n(c[10]), u34 = n(c[13]), u5 = n(c[16]);
      rows.push({ market_id: m.id, geoid: `${st}${co}`, level: "county", name: c[5]?.trim(), year: y, units_1: u1, units_2_4: u2 + u34, units_5_plus: u5, units_total: u1 + u2 + u34 + u5 });
    }
    // Place-level file: ..., County Code [3], ..., FIPS MCD Code [6], ..., Place Name [16], then (bldgs, units, value) for 1 / 2 / 3-4 / 5+ units.
    if (!region) continue;
    try {
      const ptxt = await getText(`https://www2.census.gov/econ/bps/Place/${region}${y}a.txt`);
      for (const line of ptxt.split(/\r?\n/).slice(2)) {
        const c = line.split(",");
        if (c.length < 28) continue;
        const st = c[1].trim().padStart(2, "0"), co = c[3].trim().padStart(3, "0"), mcd = c[6].trim().padStart(5, "0");
        if (st !== m.state_fips || !m.county_fips.includes(co)) continue;
        const geoid = `${st}${co}${mcd}`;
        if (known.size && !known.has(geoid)) continue;
        const u1 = n(c[18]), u2 = n(c[21]), u34 = n(c[24]), u5 = n(c[27]);
        rows.push({ market_id: m.id, geoid, level: "cousub", name: c[16]?.trim(), year: y, units_1: u1, units_2_4: u2 + u34, units_5_plus: u5, units_total: u1 + u2 + u34 + u5 });
      }
    } catch { /* place file missing for this year */ }
  }
  const written = await write("permits", m.id, rows);
  const places = new Set(rows.filter((r: any) => r.level === "cousub").map((r: any) => r.geoid)).size;
  return { rows: written, message: `BPS permits ${Math.min(...years)}–${Math.max(...years)}: ${m.county_fips.length} counties, ${places} municipalities` };
}

// ---------------------------------------------------------------- dispatcher
/** Geocode CoStar under-construction projects with Mapbox, biased to the market's counties. */
async function geocodePipeline(m: Market) {
  const token = process.env.MAPBOX_SECRET_TOKEN || process.env.NEXT_PUBLIC_MAPBOX_TOKEN;
  if (!token) throw new Error("NEXT_PUBLIC_MAPBOX_TOKEN is not set");
  const c = await getCostar(m.id);
  if (!c.pipeline.length) return { rows: 0, message: "No CoStar pipeline loaded" };
  // Rough box around the market (about 45 miles from its center), so street-only addresses resolve locally.
  const bbox = [m.center_lng - 0.75, m.center_lat - 0.55, m.center_lng + 0.75, m.center_lat + 0.55].map((v) => v.toFixed(3)).join(",");
  const out: { id: number; lat: number | null; lng: number | null; note: string }[] = [];
  for (const p of c.pipeline) {
    const q = `${p.address ?? p.name}, WI`;
    const url = `https://api.mapbox.com/search/geocode/v6/forward?q=${encodeURIComponent(q)}&country=us&bbox=${bbox}&proximity=${m.center_lng},${m.center_lat}&limit=1&types=address,street&access_token=${token}`;
    try {
      const j = await getJSON<any>(url);
      const f = j.features?.[0];
      if (f) out.push({ id: p.id, lng: f.geometry.coordinates[0], lat: f.geometry.coordinates[1], note: `${f.properties?.feature_type ?? ""}: ${f.properties?.full_address ?? f.properties?.name ?? ""}`.slice(0, 200) });
      else out.push({ id: p.id, lat: null, lng: null, note: "not found" });
    } catch (e) {
      out.push({ id: p.id, lat: null, lng: null, note: String(e instanceof Error ? e.message : e).slice(0, 200) });
    }
  }
  await rpc("costar_set_coords", { p_rows: out });
  const ok = out.filter((o) => o.lat !== null);
  const street = out.filter((o) => o.note.startsWith("street"));
  return { rows: ok.length, message: `Geocoded ${ok.length} of ${out.length} projects${street.length ? ` (${street.length} to street level only)` : ""}` };
}

export async function runSource(source: Source, m: Market) {
  try {
    const out =
      source === "acs" ? await ingestAcs(m)
      : source === "boundaries" ? await ingestBoundaries(m)
      : source === "fmr" ? await ingestFmr(m)
      : source === "zillow" ? await ingestZillow(m)
      : source === "laus" ? await ingestLaus(m)
      : source === "pipeline" ? await geocodePipeline(m)
      : await ingestPermits(m);
    await rpc("log_ingest", { p_source: source, p_market: m.id, p_status: "ok", p_rows: out.rows, p_message: out.message });
    return { source, market: m.id, status: "ok", ...out };
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    await rpc("log_ingest", { p_source: source, p_market: m.id, p_status: "error", p_rows: 0, p_message: message }).catch(() => {});
    return { source, market: m.id, status: "error", rows: 0, message };
  }
}
