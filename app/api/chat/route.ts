import { betaTool } from "@anthropic-ai/sdk/helpers/beta/json-schema";
import { NextRequest, NextResponse } from "next/server";
import { getMarkets, supabase } from "@/lib/supabase";
import { getAreas, getMarketSummary, topTracts } from "@/lib/data";
import { geocode, radiusSummary } from "@/lib/radius";
import { AREA_METRICS, METRICS, METRIC_KEYS } from "@/lib/metrics";
import { DEFAULT_MARKET } from "@/config/region";
import { getCostar } from "@/lib/costar";

export const maxDuration = 120;
export const dynamic = "force-dynamic";

const SYSTEM = `You are the market research assistant in the Milwaukee market map, a Marquette University AI in Real Estate Lab prototype for apartment and residential market research.
Answer questions about the Milwaukee metro (Milwaukee, Waukesha, Ozaukee and Washington counties) and its municipalities (cities, villages and towns such as Shorewood, Wauwatosa or Whitefish Bay) using the tools. They read a database of public data:
- U.S. Census ACS 5-year estimates (county, municipality = county subdivision, census tract)
- Zillow Observed Rent Index (ZORI) and Home Value Index (ZHVI): metro, city and ZIP, monthly
- HUD Fair Market Rents (county)
- BLS Local Area Unemployment Statistics (counties; cities of 25,000+)
- Census Building Permits Survey (county and municipality, annual units)
- CoStar multifamily (licensed): submarket snapshots, market history/forecast by quality slice, under-construction pipeline. CoStar submarkets do not match municipal borders; say which submarket a figure covers.

Rules:
- IMPORTANT: The data in this deployment is SYNTHETIC demo data modeled on the sources above, not real measurements. Begin every answer with one short line saying so, and treat source names and vintages as the format the data follows, not as proof the figures are real.
- Use tools for every number. Never invent figures; if data is missing, say which source hasn't been loaded.
- Name the source and vintage for each figure (e.g. "ACS 2020-2024", "ZORI Oct 2026").
- ACS figures are 5-year estimates with margins of error; say so when comparing small places or tracts.
- When several municipalities are combined, medians are household-weighted averages, not true medians; say so.
- Write like an analyst memo: short paragraphs, compact tables when comparing places, no hype, no emoji.
- Shares are stored as decimals (0.42 = 42%).`;

const pick = (rows: any[], names: string[]) => {
  const want = names.map((n) => n.toLowerCase().replace(/^st\.?\s/, "saint ").replace(/\s+(city|village|town)$/, "").trim());
  const norm = (s: string) => s.toLowerCase().replace(/^st\.?\s/, "saint ");
  return rows.filter((r) => want.includes(norm(r.base)) || names.includes(r.geoid));
};

function tools() {
  return [
    betaTool({
      name: "list_municipalities",
      description: "List every municipality (city, village, town) in a market with geoid, county, population and kind.",
      inputSchema: { type: "object", properties: { market_id: { type: "string" } }, additionalProperties: false },
      run: async ({ market_id }) => {
        const a = await getAreas(market_id ?? DEFAULT_MARKET);
        return JSON.stringify(a.map((x) => ({ geoid: x.geoid, name: x.base, kind: x.kind, county: x.county, population: x.population })));
      },
    }),
    betaTool({
      name: "municipality_profiles",
      description: `Full profile for one or more municipalities by name (e.g. ["Shorewood","Whitefish Bay"]) or geoid: ACS metrics, latest Zillow ZORI/ZHVI with 12-month change, permits (last year and last 5 years), BLS unemployment where available. Fields: ${AREA_METRICS.map((m) => m.key).join(", ")}.`,
      inputSchema: {
        type: "object",
        properties: { names: { type: "array", items: { type: "string" }, maxItems: 30 }, market_id: { type: "string" } },
        required: ["names"], additionalProperties: false,
      },
      run: async ({ names, market_id }) => {
        const a = pick(await getAreas(market_id ?? DEFAULT_MARKET), names);
        if (!a.length) return `No municipality matched ${JSON.stringify(names)}. Call list_municipalities for valid names.`;
        return JSON.stringify(a.map(({ lat, lng, ...r }) => r));
      },
    }),
    betaTool({
      name: "rank_municipalities",
      description: `Rank municipalities by a metric. Metrics: ${AREA_METRICS.map((m) => `${m.key} (${m.label})`).join("; ")}.`,
      inputSchema: {
        type: "object",
        properties: {
          metric: { type: "string", enum: AREA_METRICS.map((m) => m.key) },
          order: { type: "string", enum: ["desc", "asc"] },
          limit: { type: "integer", minimum: 1, maximum: 60 },
          min_population: { type: "integer", description: "Skip small places (default 2000)" },
          market_id: { type: "string" },
        },
        required: ["metric", "order", "limit"], additionalProperties: false,
      },
      run: async ({ metric, order, limit, min_population, market_id }) => {
        const a = (await getAreas(market_id ?? DEFAULT_MARKET)).filter((x) => Number(x.population ?? 0) >= (min_population ?? 2000) && x[metric] !== null && x[metric] !== undefined);
        a.sort((x, y) => (order === "asc" ? 1 : -1) * (Number(x[metric]) - Number(y[metric])));
        return JSON.stringify(a.slice(0, limit).map((x) => ({ name: x.base, kind: x.kind, county: x.county, population: x.population, [metric]: x[metric] })));
      },
    }),
    betaTool({
      name: "radius_summary",
      description: "Demographic summary within a radius (miles) of an address or point, from ACS tracts whose centroid is inside the circle.",
      inputSchema: {
        type: "object",
        properties: { address: { type: "string" }, lat: { type: "number" }, lng: { type: "number" }, miles: { type: "number", minimum: 0.25, maximum: 10 } },
        required: ["miles"], additionalProperties: false,
      },
      run: async ({ address, lat, lng, miles }) => {
        let p = { lat, lng } as { lat?: number; lng?: number };
        let matched: string | null = null;
        if (address) { const g = await geocode(address); p = g; matched = g.address; }
        if (p.lat === undefined || p.lng === undefined) return "Give an address or lat/lng.";
        const { tract_ids, ...r } = await radiusSummary(DEFAULT_MARKET, p.lat, p.lng, miles);
        return JSON.stringify({ matched_address: matched, ...r });
      },
    }),
    betaTool({
      name: "market_summary",
      description: "County-level summary for the market: county ACS metrics, household-weighted totals, HUD FMR, Zillow metro ZORI and ZHVI series, ZIP-level latest ZORI, county unemployment and permits.",
      inputSchema: { type: "object", properties: { market_id: { type: "string" } }, additionalProperties: false },
      run: async ({ market_id }) => {
        const s = await getMarketSummary(market_id ?? DEFAULT_MARKET);
        if (!s) return `No market "${market_id}". Valid ids: ${(await getMarkets()).map((m) => m.id).join(", ")}`;
        return JSON.stringify({ ...s, zoriMetro: s.zoriMetro.slice(-37), zhviMetro: s.zhviMetro.slice(-37), laus: s.laus.slice(-13 * s.market.county_fips.length) });
      },
    }),
    betaTool({
      name: "rank_tracts",
      description: `Rank census tracts by an ACS metric. Metrics: ${METRICS.map((m) => `${m.key} (${m.label})`).join("; ")}.`,
      inputSchema: {
        type: "object",
        properties: {
          metric: { type: "string", enum: METRIC_KEYS },
          order: { type: "string", enum: ["desc", "asc"] },
          limit: { type: "integer", minimum: 1, maximum: 50 },
          min_population: { type: "integer", description: "Skip tiny tracts (default 500)" },
          market_id: { type: "string" },
        },
        required: ["metric", "order", "limit"], additionalProperties: false,
      },
      run: async ({ metric, order, limit, min_population, market_id }) =>
        JSON.stringify(await topTracts(market_id ?? DEFAULT_MARKET, metric, order, limit, min_population ?? 500)),
    }),
    betaTool({
      name: "rent_trend",
      description: "Monthly Zillow series (ZORI rent or ZHVI value) for municipalities (by name) or ZIP codes, up to 6 years.",
      inputSchema: {
        type: "object",
        properties: {
          index: { type: "string", enum: ["zori", "zhvi"] },
          municipalities: { type: "array", items: { type: "string" }, maxItems: 10 },
          zips: { type: "array", items: { type: "string" }, maxItems: 10 },
        },
        required: ["index"], additionalProperties: false,
      },
      run: async ({ index, municipalities, zips }) => {
        const out: any[] = [];
        if (municipalities?.length) {
          const ids = pick(await getAreas(DEFAULT_MARKET), municipalities).map((a) => a.geoid);
          const { data } = await supabase.from("zillow").select("city,area_geoid,month,value").eq("index", index).eq("region_type", "city").in("area_geoid", ids).order("month");
          out.push(...(data ?? []));
        }
        if (zips?.length) {
          const { data } = await supabase.from("zillow").select("region,city,month,value").eq("index", index).eq("region_type", "zip").in("region", zips).order("month");
          out.push(...(data ?? []));
        }
        return out.length ? JSON.stringify(out) : "No Zillow series for those places (Zillow does not cover every small municipality).";
      },
    }),
    betaTool({
      name: "costar_submarkets",
      description: "CoStar multifamily submarket snapshot (units, vacancy, asking/effective rent, rent growth, under construction, absorption, cap rate, sale price/unit). Optionally filter by CoStar market name (e.g. 'Milwaukee - WI USA', 'Madison - WI USA').",
      inputSchema: { type: "object", properties: { costar_market: { type: "string" } }, additionalProperties: false },
      run: async ({ costar_market }) => {
        const c = await getCostar(DEFAULT_MARKET);
        const rows = c.submarkets.filter((s) => !costar_market || s.costar_market.toLowerCase().includes(String(costar_market).toLowerCase()));
        return rows.length ? JSON.stringify({ as_of: c.submarkets_as_of, rows }) : "No CoStar submarket data loaded for that market.";
      },
    }),
    betaTool({
      name: "costar_market_trends",
      description: "CoStar Milwaukee market annual history and forecast (2014-2030 plus YTD) by quality slice ('all','4-5','3','1-2'), plus the under-construction pipeline if include_pipeline.",
      inputSchema: {
        type: "object",
        properties: { slice: { type: "string", enum: ["all", "4-5", "3", "1-2"] }, include_pipeline: { type: "boolean" } },
        additionalProperties: false,
      },
      run: async ({ slice, include_pipeline }) => {
        const c = await getCostar(DEFAULT_MARKET);
        const trends = c.trends.filter((t) => t.slice === (slice ?? "all"));
        if (!trends.length) return "No CoStar trend data loaded.";
        return JSON.stringify({ as_of: c.trends_as_of, trends, pipeline: include_pipeline ? c.pipeline.map(({ lat, lng, ...p }: any) => p) : undefined });
      },
    }),
  ];
}

type ChatMessage = { role: "user" | "assistant"; content: string };

const NVIDIA_URL = process.env.NVIDIA_BASE_URL ?? "https://integrate.api.nvidia.com/v1";
const NVIDIA_MODEL = (process.env.NVIDIA_MODEL ?? "").trim() || "nvidia/nemotron-3-ultra-550b-a55b";
/** Tolerate a pasted key with quotes, whitespace/newlines, or a leading "Bearer ". */
const nvidiaKey = () => (process.env.NVIDIA_API_KEY ?? "").trim().replace(/^["']|["']$/g, "").replace(/^Bearer\s+/i, "").trim();

/** Nemotron via NVIDIA's OpenAI-compatible API: same tools, plain tool-calling loop. */
async function chatNvidia(messages: ChatMessage[], context?: string): Promise<string> {
  const defs = tools() as any[];
  const byName = new Map(defs.map((t) => [t.name, t]));
  const oaTools = defs.map((t) => ({ type: "function", function: { name: t.name, description: t.description, parameters: t.input_schema } }));
  const system = context ? `${SYSTEM}\n\nThe user currently has these municipalities selected on the map: ${context}` : SYSTEM;
  const convo: any[] = [{ role: "system", content: system }, ...messages.slice(-20).map((m) => ({ role: m.role, content: m.content }))];
  for (let i = 0; i < 8; i++) {
    const r = await fetch(`${NVIDIA_URL}/chat/completions`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${nvidiaKey()}` },
      body: JSON.stringify({ model: NVIDIA_MODEL, messages: convo, tools: oaTools, tool_choice: "auto", temperature: 0.2, max_tokens: 4096 }),
    });
    const body = await r.text();
    if (!r.ok) throw new Error(`NVIDIA API ${r.status} (model ${NVIDIA_MODEL}): ${body.slice(0, 300)}`);
    const msg = JSON.parse(body).choices?.[0]?.message;
    if (!msg) throw new Error("NVIDIA API returned no message");
    convo.push(msg);
    if (!msg.tool_calls?.length) return msg.content || "(no answer)";
    const results = await Promise.all(msg.tool_calls.map(async (call: any) => {
      let out: string;
      try {
        const tool = byName.get(call.function.name);
        out = tool ? String(await tool.run(JSON.parse(call.function.arguments || "{}"))) : `Unknown tool ${call.function.name}`;
      } catch (e) { out = `Tool error: ${e instanceof Error ? e.message : String(e)}`; }
      return { role: "tool", tool_call_id: call.id, content: out.slice(0, 60000) };
    }));
    convo.push(...results);
  }
  return "I couldn't finish that within the tool-call limit. Try a narrower question.";
}

export async function POST(req: NextRequest) {
  if (!nvidiaKey()) {
    return NextResponse.json({ error: "Chat is not configured yet: add NVIDIA_API_KEY in the Vercel project settings and redeploy." }, { status: 503 });
  }
  try {
    const { messages, context } = (await req.json()) as { messages: ChatMessage[]; context?: string };
    return NextResponse.json({ reply: await chatNvidia(messages, context) });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 502 });
  }
}
