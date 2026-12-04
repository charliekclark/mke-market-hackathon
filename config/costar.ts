/**
 * How CoStar's Milwaukee submarkets line up with Census municipalities (county subdivisions).
 * Approximate: drawn from CoStar's submarket map. Several submarkets lie inside the City of Milwaukee,
 * so the city maps to all of them. Edit here if a boundary looks wrong.
 */
export const COSTAR_MARKET = "Milwaukee - WI USA";

/** Explicit municipality -> submarket(s). Names are Census base names (no "city"/"village"). */
export const COSTAR_MUNI_MAP: Record<string, string[]> = {
  Milwaukee: ["Downtown Milwaukee", "UW-M", "Marquette/Miller Valley", "Central Milwaukee", "Northwest Milwaukee", "South Milwaukee"],
  "Brown Deer": ["Brown Deer"],
  Glendale: ["Central Milwaukee"],
  Shorewood: ["Shorewood/Whitefish Bay"],
  "Whitefish Bay": ["Shorewood/Whitefish Bay"],
  "Fox Point": ["North Shore"],
  Bayside: ["North Shore"],
  "River Hills": ["North Shore"],
  Wauwatosa: ["Wauwatosa/West Allis"],
  "West Allis": ["Wauwatosa/West Allis"],
  "West Milwaukee": ["Wauwatosa/West Allis"],
  Brookfield: ["Eastern Waukesha County"],
  Waukesha: ["Eastern Waukesha County"],
  Pewaukee: ["Eastern Waukesha County"],
  "New Berlin": ["Eastern Waukesha County"],
  "Elm Grove": ["Eastern Waukesha County"],
  "Menomonee Falls": ["Eastern Waukesha County"],
  Butler: ["Eastern Waukesha County"],
  Mequon: ["Southern Ozaukee County"],
  Thiensville: ["Southern Ozaukee County"],
  Cedarburg: ["Southern Ozaukee County"],
  Grafton: ["Southern Ozaukee County"],
};

/** Everything else falls back by county. */
export const COSTAR_COUNTY_DEFAULT: Record<string, string> = {
  "Milwaukee County": "Southern Milwaukee County",
  "Waukesha County": "Outlying Waukesha County",
  "Ozaukee County": "Northern Ozaukee County",
  "Washington County": "Washington County",
};

export function costarSubmarketsFor(base: string, county: string): string[] {
  return COSTAR_MUNI_MAP[base] ?? (COSTAR_COUNTY_DEFAULT[county] ? [COSTAR_COUNTY_DEFAULT[county]] : []);
}
