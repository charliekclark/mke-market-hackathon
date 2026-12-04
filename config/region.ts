/**
 * Everything region-specific lives here. To point the tool at another metro,
 * change the markets row (supabase/schema.sql seed) and these submarket presets.
 */
export const DEFAULT_MARKET = "mke";

/** Named groups of municipalities (county subdivisions), by name as the Census spells them minus "city/village/town". */
export const SUBMARKET_PRESETS: { id: string; name: string; members: string[] }[] = [
  { id: "north-shore", name: "North Shore", members: ["Shorewood", "Whitefish Bay", "Fox Point", "Glendale", "Bayside", "River Hills"] },
  { id: "city-of-milwaukee", name: "City of Milwaukee", members: ["Milwaukee"] },
  { id: "west-suburbs", name: "West (Wauwatosa / West Allis)", members: ["Wauwatosa", "West Allis", "West Milwaukee", "Greenfield"] },
  { id: "south-shore", name: "South Shore", members: ["St. Francis", "Cudahy", "South Milwaukee", "Oak Creek"] },
  { id: "southwest-milwaukee-co", name: "SW Milwaukee County", members: ["Franklin", "Greendale", "Hales Corners"] },
  { id: "northwest-milwaukee-co", name: "NW Milwaukee County", members: ["Brown Deer"] },
  { id: "waukesha-east", name: "Waukesha County – east", members: ["Brookfield", "Elm Grove", "New Berlin", "Menomonee Falls", "Butler"] },
  { id: "waukesha-central", name: "Waukesha County – central", members: ["Waukesha", "Pewaukee", "Sussex", "Hartland", "Delafield", "Oconomowoc"] },
  { id: "ozaukee", name: "Ozaukee County", members: ["Mequon", "Thiensville", "Cedarburg", "Grafton", "Port Washington", "Saukville"] },
  { id: "washington", name: "Washington County", members: ["West Bend", "Germantown", "Hartford", "Jackson", "Slinger", "Richfield"] },
];

/** Raster overlays from public ArcGIS MapServers (rendered through their /export endpoint). Add county/city GIS services here. */
export const GIS_OVERLAYS: { id: string; name: string; url: string; layers?: string; opacity?: number; source: string }[] = [
  { id: "flood", name: "FEMA flood zones (NFHL)", url: "https://hazards.fema.gov/arcgis/rest/services/public/NFHL/MapServer", layers: "show:28", opacity: 0.55, source: "FEMA National Flood Hazard Layer" },
  // Example: { id: "zoning", name: "City of Milwaukee zoning", url: "<MapServer URL from the city's ArcGIS REST directory>", opacity: 0.5, source: "City of Milwaukee" },
];

/** Broker / research houses whose public quarterly reports are worth loading for apartments. */
export const REPORT_PUBLISHERS = ["Cushman & Wakefield", "CBRE", "Colliers", "JLL", "Marcus & Millichap", "Berkadia", "Newmark", "Other"];
