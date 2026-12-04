/** Parse a CoStar multifamily submarket export ("GeographyList" CSV) into costar_submarkets rows. */
const COLS: Record<string, string> = {
  "Market": "costar_market", "Submarket": "submarket", "Asset Value": "asset_value", "Vacancy Rate": "vacancy_rate",
  "Stabilized Vacancy": "stabilized_vacancy", "Market Asking Rent/Unit": "asking_rent", "Annual Rent Growth": "rent_growth",
  "Inventory Units": "inventory_units", "12 Mo Delivered Units": "delivered_12mo", "Under Constr Units": "under_constr_units",
  "Under Constr % of Inventory": "under_constr_pct", "12 Mo Absorption Units": "absorption_12mo", "Market Sale Price/Unit": "sale_price_unit",
  "12 Mo Sales Vol": "sales_vol_12mo", "12 Mo Sales Vol Growth": "sales_vol_growth", "Market Cap Rate": "cap_rate",
  "Market Effective Rent/Unit": "effective_rent", "Market Asking Rent/SF": "asking_rent_sf", "Market Effective Rent/SF": "effective_rent_sf",
  "Number Of Buildings": "buildings", "Vacant Units": "vacancy_units",
};

function splitLine(line: string) {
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

export function num(s: string | undefined): number | null {
  let t = (s ?? "").trim();
  if (!t || t === "-" || t === "N/A") return null;
  const neg = t.startsWith("(") && t.endsWith(")");
  t = t.replace(/[()$,\s]/g, "");
  let mult = 1;
  if (t.endsWith("%")) { t = t.slice(0, -1); mult = 0.01; }
  else if (/[MK]$/.test(t)) { mult = t.endsWith("M") ? 1e6 : 1e3; t = t.slice(0, -1); }
  const v = Number(t) * mult;
  return Number.isFinite(v) ? (neg ? -v : v) : null;
}

export function parseCostarCsv(text: string) {
  const lines = text.replace(/^﻿/, "").split(/\r?\n/).filter((l) => l.trim());
  if (!lines.length) throw new Error("Empty file");
  const head = splitLine(lines[0]).map((h) => h.trim());
  if (!head.includes("Submarket")) throw new Error("Expected a CoStar submarket export with a 'Submarket' column");
  const known = head.filter((h) => COLS[h]);
  const rows = lines.slice(1).map(splitLine).filter((c) => c[head.indexOf("Submarket")]?.trim()).map((c) => {
    const r: Record<string, any> = {};
    head.forEach((h, i) => {
      const k = COLS[h];
      if (!k) return;
      r[k] = k === "costar_market" || k === "submarket" ? c[i]?.trim() : num(c[i]);
    });
    if (!r.costar_market) r.costar_market = "Unknown";
    return r;
  });
  return { rows, columns: known, ignored: head.filter((h) => !COLS[h]) };
}
