/** "Shorewood village, Milwaukee County, Wisconsin" -> { base: "Shorewood", kind: "village", county: "Milwaukee County" } */
export function parseMuniName(full: string) {
  const [head, county = ""] = String(full).split(",").map((x) => x.trim());
  const m = head.match(/^(.*)\s(city|village|town|CDP)$/i);
  return { base: m ? m[1] : head, kind: m ? m[2].toLowerCase() : "", county };
}
