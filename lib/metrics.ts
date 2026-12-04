export type MetricKey =
  | "population" | "median_hh_income" | "per_capita_income" | "median_gross_rent" | "median_home_value"
  | "median_age" | "renter_share" | "vacancy_rate" | "multifamily_share" | "built_2010_plus_share"
  | "bachelors_plus_share" | "unemployment_rate" | "poverty_rate" | "rent_burden_share" | "mean_commute_min";

export type Fmt = "int" | "usd" | "pct" | "num";

export const METRICS: { key: MetricKey; label: string; fmt: Fmt; table: string }[] = [
  { key: "median_hh_income", label: "Median household income", fmt: "usd", table: "B19013" },
  { key: "median_gross_rent", label: "Median gross rent", fmt: "usd", table: "B25064" },
  { key: "median_home_value", label: "Median home value", fmt: "usd", table: "B25077" },
  { key: "renter_share", label: "Renter-occupied share", fmt: "pct", table: "B25003" },
  { key: "rent_burden_share", label: "Rent-burdened households (30%+)", fmt: "pct", table: "B25070" },
  { key: "population", label: "Population", fmt: "int", table: "B01003" },
  { key: "median_age", label: "Median age", fmt: "num", table: "B01002" },
  { key: "per_capita_income", label: "Per capita income", fmt: "usd", table: "B19301" },
  { key: "vacancy_rate", label: "Housing vacancy rate", fmt: "pct", table: "B25002" },
  { key: "multifamily_share", label: "Units in 5+ unit buildings", fmt: "pct", table: "B25024" },
  { key: "built_2010_plus_share", label: "Units built 2010 or later", fmt: "pct", table: "B25034" },
  { key: "bachelors_plus_share", label: "Bachelor's degree or higher (25+)", fmt: "pct", table: "B15003" },
  { key: "unemployment_rate", label: "Unemployment rate (ACS)", fmt: "pct", table: "B23025" },
  { key: "poverty_rate", label: "Poverty rate", fmt: "pct", table: "B17001" },
  { key: "mean_commute_min", label: "Mean commute (minutes)", fmt: "num", table: "B08013 / B08303" },
];

export const METRIC_KEYS = METRICS.map((m) => m.key);

export function metricDef(key: string) {
  return METRICS.find((m) => m.key === key) ?? METRICS[0];
}

export function fmt(v: number | null | undefined, f: Fmt): string {
  if (v === null || v === undefined || Number.isNaN(Number(v))) return "—";
  const n = Number(v);
  switch (f) {
    case "usd":
      return n >= 1e6 ? `$${(n / 1e6).toFixed(2)}M` : `$${Math.round(n).toLocaleString("en-US")}`;
    case "pct":
      return `${(n * 100).toFixed(1)}%`;
    case "int":
      return Math.round(n).toLocaleString("en-US");
    default:
      return n.toLocaleString("en-US", { maximumFractionDigits: 1 });
  }
}

/** Extra per-municipality fields (Zillow, permits, BLS) the explorer can map and compare. */
export const AREA_EXTRAS: { key: string; label: string; fmt: Fmt; source: string }[] = [
  { key: "zori", label: "Zillow rent index (ZORI)", fmt: "usd", source: "Zillow ZORI, city" },
  { key: "zori_yoy", label: "ZORI change, 12 mo", fmt: "pct", source: "Zillow ZORI, city" },
  { key: "zhvi", label: "Zillow home value (ZHVI)", fmt: "usd", source: "Zillow ZHVI, city" },
  { key: "zhvi_yoy", label: "ZHVI change, 12 mo", fmt: "pct", source: "Zillow ZHVI, city" },
  { key: "permits_5yr_total", label: "Units permitted, last 5 yrs", fmt: "int", source: "Census BPS, place" },
  { key: "permits_5yr_5_plus", label: "5+ unit bldg units permitted, 5 yrs", fmt: "int", source: "Census BPS, place" },
  { key: "laus_rate", label: "Unemployment rate (BLS, cities 25k+)", fmt: "pct", source: "BLS LAUS, city" },
  { key: "costar_rent", label: "Asking rent / unit (CoStar submarket)", fmt: "usd", source: "CoStar, by submarket — municipality shows its submarket" },
  { key: "costar_vacancy", label: "Apartment vacancy (CoStar submarket)", fmt: "pct", source: "CoStar, by submarket — municipality shows its submarket" },
  { key: "costar_rent_growth", label: "Asking rent growth, 12 mo (CoStar)", fmt: "pct", source: "CoStar, by submarket — municipality shows its submarket" },
  { key: "costar_cap_rate", label: "Market cap rate (CoStar submarket)", fmt: "pct", source: "CoStar, by submarket — municipality shows its submarket" },
];

export const AREA_METRICS: { key: string; label: string; fmt: Fmt; source: string }[] = [
  ...METRICS.map((m) => ({ key: m.key as string, label: m.label, fmt: m.fmt, source: `ACS ${m.table}` })),
  ...AREA_EXTRAS,
];

export function areaMetricDef(key: string) {
  return AREA_METRICS.find((m) => m.key === key) ?? AREA_METRICS[0];
}
