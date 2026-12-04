"use client";
import mapboxgl from "mapbox-gl";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Market, Site } from "@/lib/supabase";
import type { AreaRow } from "@/lib/data";
import { AREA_METRICS, METRICS, areaMetricDef, fmt, metricDef } from "@/lib/metrics";
import { GIS_OVERLAYS, SUBMARKET_PRESETS } from "@/config/region";
import { CostarCard } from "@/components/CostarCard";
import type { Costar } from "@/lib/costar";

const TOKEN = process.env.NEXT_PUBLIC_MAPBOX_TOKEN;
// Navy sequential ramp (Lab primary) and a navy ↔ gold diverging ramp for change.
const SEQ = ["#eef2f8", "#d3dcec", "#a9badb", "#7d95c4", "#5272aa", "#2f4f8a", "#183566"];
const DIV = ["#2f4f8a", "#9fb1d3", "#e8e6df", "#ecc96a", "#c99a12"];
const DIV_BREAKS = [-0.02, -0.005, 0.005, 0.02];
const NAVY = "#1b356b";
const GOLD = "#f2c21b";

type Layer = "areas" | "tracts" | "zips" | "none";
type Radius = { address: string | null; center: { lat: number; lng: number }; radius_miles: number; tracts: number; source: string; totals: Record<string, number | null> | null };

const areaId = (geoid: string) => Number(geoid.slice(2));

function quantileBreaks(values: number[], n: number) {
  const v = values.filter((x) => Number.isFinite(x)).sort((a, b) => a - b);
  if (!v.length) return [];
  const out: number[] = [];
  for (let i = 1; i < n; i++) out.push(v[Math.floor((i / n) * (v.length - 1))]);
  return [...new Set(out)];
}

function stepExpr(prop: string, breaks: number[], colors: string[]): any {
  if (!breaks.length) return colors[0];
  const expr: any[] = ["step", ["to-number", ["get", prop]], colors[0]];
  breaks.forEach((b, i) => expr.push(b, colors[Math.min(i + 1, colors.length - 1)]));
  return ["case", ["==", ["get", prop], null], "rgba(0,0,0,0)", expr];
}

function circle(lng: number, lat: number, mi: number) {
  const pts: number[][] = [];
  for (let i = 0; i <= 64; i++) {
    const a = (i / 64) * 2 * Math.PI;
    pts.push([lng + ((mi / 69.17) * Math.cos(a)) / Math.cos((lat * Math.PI) / 180), lat + (mi / 69.17) * Math.sin(a)]);
  }
  return { type: "Feature", geometry: { type: "Polygon", coordinates: [pts] }, properties: {} };
}

export function Explorer({ markets, initialMarket }: { markets: Market[]; initialMarket?: string }) {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<mapboxgl.Map | null>(null);
  const hoverId = useRef<{ src: string; id: number } | null>(null);
  const [ready, setReady] = useState(false);
  const [marketId, setMarketId] = useState(initialMarket ?? markets[0]?.id);
  const market = markets.find((m) => m.id === marketId)!;

  const [layer, setLayer] = useState<Layer>("areas");
  const [metric, setMetric] = useState("median_gross_rent");
  const [tractMetric, setTractMetric] = useState("median_gross_rent");
  const [overlays, setOverlays] = useState<string[]>([]);
  const [showSites, setShowSites] = useState(true);
  const [legend, setLegend] = useState<{ title: string; colors: string[]; labels: string[] } | null>(null);
  const [hover, setHover] = useState<Record<string, any> | null>(null);

  const [areas, setAreas] = useState<AreaRow[]>([]);
  const [metroZ, setMetroZ] = useState<any[]>([]);
  const [geo, setGeo] = useState<{ areas: any; tracts: any; zips: any }>({ areas: null, tracts: null, zips: null });
  const [selected, setSelected] = useState<string[]>([]);
  const [query, setQuery] = useState("");
  const [sites, setSites] = useState<Site[]>([]);
  const [costar, setCostar] = useState<Costar | null>(null);
  const [showPipeline, setShowPipeline] = useState(true);

  const [radiusForm, setRadiusForm] = useState({ address: "", miles: "2" });
  const [radius, setRadius] = useState<Radius | null>(null);
  const [radiusMsg, setRadiusMsg] = useState<string | null>(null);

  // ---------------------------------------------------------------- map init
  useEffect(() => {
    if (!TOKEN || !el.current || map.current) return;
    mapboxgl.accessToken = TOKEN;
    const m = new mapboxgl.Map({ container: el.current, style: "mapbox://styles/mapbox/light-v11", center: [market.center_lng, market.center_lat], zoom: market.zoom });
    m.addControl(new mapboxgl.NavigationControl({ showCompass: false }), "top-right");
    m.on("load", () => {
      const empty = { type: "FeatureCollection", features: [] } as any;
      const below = m.getStyle().layers.find((l) => l.type === "symbol")?.id;
      for (const o of GIS_OVERLAYS) {
        const qs = `bbox={bbox-epsg-3857}&bboxSR=3857&imageSR=3857&size=256,256&format=png32&transparent=true&f=image${o.layers ? `&layers=${encodeURIComponent(o.layers)}` : ""}`;
        m.addSource(`ov-${o.id}`, { type: "raster", tiles: [`${o.url}/export?${qs}`], tileSize: 256 });
        m.addLayer({ id: `ov-${o.id}`, type: "raster", source: `ov-${o.id}`, paint: { "raster-opacity": o.opacity ?? 0.6 }, layout: { visibility: "none" } }, below);
      }
      for (const src of ["tracts", "zips", "areas"]) {
        m.addSource(src, { type: "geojson", data: empty });
        m.addLayer({ id: `${src}-fill`, type: "fill", source: src, paint: { "fill-color": "rgba(0,0,0,0)", "fill-opacity": 0.75 } }, below);
        m.addLayer({
          id: `${src}-line`, type: "line", source: src,
          paint: {
            "line-color": ["case", ["boolean", ["feature-state", "hover"], false], NAVY, "#ffffff"],
            "line-width": ["case", ["boolean", ["feature-state", "hover"], false], 2, src === "areas" ? 1.2 : 0.5],
          },
        }, below);
      }
      // Selected municipalities: gold wash + heavy navy outline, drawn above the choropleth.
      m.addLayer({ id: "areas-sel-fill", type: "fill", source: "areas", paint: { "fill-color": GOLD, "fill-opacity": ["case", ["boolean", ["feature-state", "selected"], false], 0.28, 0] } }, below);
      m.addLayer({ id: "areas-sel-line", type: "line", source: "areas", paint: { "line-color": NAVY, "line-width": ["case", ["boolean", ["feature-state", "selected"], false], 3, 0] } }, below);
      m.addSource("labels", { type: "geojson", data: empty });
      m.addLayer({
        id: "labels", type: "symbol", source: "labels", minzoom: 9.5,
        layout: { "text-field": ["get", "name"], "text-size": ["case", ["get", "selected"], 13, 11], "text-font": ["DIN Pro Medium", "Arial Unicode MS Regular"], "text-allow-overlap": false },
        paint: { "text-color": NAVY, "text-halo-color": "#ffffff", "text-halo-width": 1.5 },
      });
      m.addSource("radius", { type: "geojson", data: empty });
      m.addLayer({ id: "radius-line", type: "line", source: "radius", paint: { "line-color": NAVY, "line-width": 2, "line-dasharray": [2, 2] } });
      m.addSource("sites", { type: "geojson", data: empty });
      m.addLayer({ id: "sites-pt", type: "circle", source: "sites", paint: { "circle-radius": 6, "circle-color": NAVY, "circle-stroke-color": GOLD, "circle-stroke-width": 2 } });
      m.addSource("pipeline", { type: "geojson", data: empty });
      m.addLayer({ id: "pipeline-pt", type: "circle", source: "pipeline", paint: {
        "circle-radius": ["interpolate", ["linear"], ["get", "units"], 20, 5, 400, 13],
        "circle-color": GOLD, "circle-stroke-color": NAVY, "circle-stroke-width": 1.5, "circle-opacity": 0.9 } });

      for (const src of ["tracts", "zips", "areas"]) {
        m.on("mousemove", `${src}-fill`, (e) => {
          const f = e.features?.[0];
          if (!f || f.id === undefined) return;
          if (hoverId.current) m.setFeatureState({ source: hoverId.current.src, id: hoverId.current.id }, { hover: false });
          hoverId.current = { src, id: f.id as number };
          m.setFeatureState({ source: src, id: f.id as number }, { hover: true });
          m.getCanvas().style.cursor = "pointer";
          setHover({ __src: src, ...f.properties });
        });
        m.on("mouseleave", `${src}-fill`, () => {
          if (hoverId.current) m.setFeatureState({ source: hoverId.current.src, id: hoverId.current.id }, { hover: false });
          hoverId.current = null;
          m.getCanvas().style.cursor = "";
          setHover(null);
        });
      }
      m.on("click", "areas-fill", (e) => {
        const g = e.features?.[0]?.properties?.geoid as string | undefined;
        if (g) setSelected((s) => (s.includes(g) ? s.filter((x) => x !== g) : [...s, g]));
      });
      m.on("click", "pipeline-pt", (e) => {
        const p = e.features?.[0]?.properties as any;
        if (p) new mapboxgl.Popup({ offset: 10 }).setLngLat((e.features![0].geometry as any).coordinates)
          .setHTML(`<strong>${esc(p.name)}</strong><br/>${esc(p.address ?? "")}<br/>${p.units} units · ${p.stories ?? "?"} stories · ${"★".repeat(Number(p.rating) || 0)}<br/>Start ${esc(p.start_date ?? "")} · Complete ${esc(p.completion ?? "")}<br/>${esc(p.developer ?? p.owner ?? "")}<br/><span style="color:#777">Under construction · CoStar</span>`).addTo(m);
      });
      m.on("mouseenter", "pipeline-pt", () => { m.getCanvas().style.cursor = "pointer"; });
      m.on("mouseleave", "pipeline-pt", () => { m.getCanvas().style.cursor = ""; });
      m.on("click", "sites-pt", (e) => {
        const p = e.features?.[0]?.properties as any;
        if (p) new mapboxgl.Popup({ offset: 10 }).setLngLat((e.features![0].geometry as any).coordinates).setHTML(`<strong>${esc(p.name)}</strong><br/>${esc(p.address ?? "")}`).addTo(m);
      });
      setReady(true);
    });
    map.current = m;
    return () => { m.remove(); map.current = null; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ---------------------------------------------------------------- data
  useEffect(() => {
    if (!marketId) return;
    setSelected([]); setRadius(null);
    Promise.all([
      fetch(`/api/areas?market=${marketId}`).then((r) => r.json()),
      fetch(`/api/geo?layer=areas&market=${marketId}`).then((r) => r.json()),
      fetch(`/api/geo?layer=tracts&market=${marketId}`).then((r) => r.json()),
      fetch(`/api/geo?layer=zips&market=${marketId}`).then((r) => r.json()),
    ]).then(([a, ag, t, z]) => {
      setAreas(a.areas ?? []); setMetroZ(a.metro ?? []);
      setGeo({ areas: ag, tracts: t, zips: z });
    });
    fetch(`/api/costar?market=${marketId}`).then((r) => r.json()).then(setCostar).catch(() => setCostar(null));
    if (map.current && market) map.current.flyTo({ center: [market.center_lng, market.center_lat], zoom: market.zoom, duration: 800 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [marketId]);

  const loadSites = useCallback(() => fetch("/api/sites").then((r) => r.json()).then((d) => Array.isArray(d) && setSites(d)), []);
  useEffect(() => { loadSites(); }, [loadSites]);

  const byGeoid = useMemo(() => new Map(areas.map((a) => [a.geoid, a])), [areas]);

  // Join the explorer's per-area fields (Zillow, permits, BLS) onto the boundary features so they can be mapped.
  const areaFc = useMemo(() => {
    if (!geo.areas?.features) return null;
    return { ...geo.areas, features: geo.areas.features.map((f: any) => ({ ...f, properties: { ...f.properties, ...(byGeoid.get(f.properties.geoid) ?? {}) } })) };
  }, [geo.areas, byGeoid]);

  // ---------------------------------------------------------------- push to map
  useEffect(() => {
    const m = map.current;
    if (!ready || !m) return;
    if (areaFc) (m.getSource("areas") as mapboxgl.GeoJSONSource).setData(areaFc);
    if (geo.tracts) (m.getSource("tracts") as mapboxgl.GeoJSONSource).setData(geo.tracts);
    if (geo.zips) (m.getSource("zips") as mapboxgl.GeoJSONSource).setData(geo.zips);
  }, [ready, areaFc, geo.tracts, geo.zips]);

  useEffect(() => {
    const m = map.current;
    if (!ready || !m) return;
    (m.getSource("labels") as mapboxgl.GeoJSONSource).setData({
      type: "FeatureCollection",
      features: areas.filter((a) => a.lat && a.population > 300).map((a) => ({ type: "Feature", geometry: { type: "Point", coordinates: [a.lng, a.lat] }, properties: { name: a.base, selected: selected.includes(a.geoid) } })),
    } as any);
    for (const a of areas) m.setFeatureState({ source: "areas", id: areaId(a.geoid) }, { selected: selected.includes(a.geoid) });
  }, [ready, areas, selected, areaFc]);

  useEffect(() => {
    const m = map.current;
    if (!ready || !m) return;
    (m.getSource("sites") as mapboxgl.GeoJSONSource).setData({ type: "FeatureCollection", features: sites.map((s) => ({ type: "Feature", geometry: { type: "Point", coordinates: [s.lng, s.lat] }, properties: s })) } as any);
    m.setLayoutProperty("sites-pt", "visibility", showSites ? "visible" : "none");
    (m.getSource("pipeline") as mapboxgl.GeoJSONSource).setData({ type: "FeatureCollection", features: (costar?.pipeline ?? []).filter((p) => p.lat && p.lng)
      .map((p) => ({ type: "Feature", geometry: { type: "Point", coordinates: [p.lng, p.lat] }, properties: p })) } as any);
    m.setLayoutProperty("pipeline-pt", "visibility", showPipeline ? "visible" : "none");
    for (const o of GIS_OVERLAYS) m.setLayoutProperty(`ov-${o.id}`, "visibility", overlays.includes(o.id) ? "visible" : "none");
    (m.getSource("radius") as mapboxgl.GeoJSONSource).setData((radius ? circle(radius.center.lng, radius.center.lat, radius.radius_miles) : { type: "FeatureCollection", features: [] }) as any);
  }, [ready, sites, showSites, overlays, radius, costar, showPipeline]);

  useEffect(() => {
    const m = map.current;
    if (!ready || !m) return;
    const vis = (id: string, on: boolean) => m.setLayoutProperty(id, "visibility", on ? "visible" : "none");
    vis("tracts-fill", layer === "tracts"); vis("tracts-line", layer === "tracts");
    vis("zips-fill", layer === "zips"); vis("zips-line", layer === "zips");
    vis("areas-fill", layer === "areas" || layer === "none");

    if (layer === "areas" && areaFc) {
      const def = areaMetricDef(metric);
      if (def.key.endsWith("_yoy")) {
        m.setPaintProperty("areas-fill", "fill-color", stepExpr(def.key, DIV_BREAKS, DIV));
        setLegend({ title: `${def.label} · by municipality`, colors: DIV, labels: ["−2%", "+2%"] });
      } else {
        const vals = areaFc.features.map((f: any) => Number(f.properties[def.key])).filter((v: number) => Number.isFinite(v) && f_ok(v));
        const breaks = quantileBreaks(vals, SEQ.length);
        m.setPaintProperty("areas-fill", "fill-color", stepExpr(def.key, breaks, SEQ));
        setLegend(breaks.length ? { title: `${def.label} · by municipality, quantiles`, colors: SEQ.slice(0, breaks.length + 1), labels: [fmt(Math.min(...vals), def.fmt), fmt(breaks[breaks.length - 1], def.fmt) + "+"] } : null);
      }
    } else if (layer === "tracts" && geo.tracts) {
      m.setPaintProperty("areas-fill", "fill-color", "rgba(0,0,0,0)");
      const def = metricDef(tractMetric);
      const vals = geo.tracts.features.map((f: any) => Number(f.properties[tractMetric])).filter((v: number) => Number.isFinite(v) && f_ok(v));
      const breaks = quantileBreaks(vals, SEQ.length);
      m.setPaintProperty("tracts-fill", "fill-color", stepExpr(tractMetric, breaks, SEQ));
      setLegend(breaks.length ? { title: `${def.label} · by tract, quantiles`, colors: SEQ.slice(0, breaks.length + 1), labels: [fmt(Math.min(...vals), def.fmt), fmt(breaks[breaks.length - 1], def.fmt) + "+"] } : null);
    } else if (layer === "zips" && geo.zips) {
      m.setPaintProperty("areas-fill", "fill-color", "rgba(0,0,0,0)");
      const vals = geo.zips.features.map((f: any) => Number(f.properties.zori)).filter((v: number) => v > 0);
      const breaks = quantileBreaks(vals, 5);
      m.setPaintProperty("zips-fill", "fill-color", stepExpr("zori", breaks, SEQ.slice(1, 7)));
      setLegend(breaks.length ? { title: "Zillow rent index (ZORI) · by ZIP", colors: SEQ.slice(1, breaks.length + 2), labels: [fmt(breaks[0], "usd") + "−", fmt(breaks[breaks.length - 1], "usd") + "+"] } : null);
    } else {
      m.setPaintProperty("areas-fill", "fill-color", "rgba(0,0,0,0)");
      setLegend(null);
    }
  }, [ready, layer, metric, tractMetric, areaFc, geo.tracts, geo.zips]);

  // ---------------------------------------------------------------- selection helpers
  const presetMembers = (p: (typeof SUBMARKET_PRESETS)[number]) =>
    p.members.flatMap((name) => {
      const hits = areas.filter((a) => a.base.toLowerCase() === name.toLowerCase());
      const cities = hits.filter((a) => a.kind !== "town");
      return (cities.length ? cities : hits).map((a) => a.geoid);
    });
  const presetOn = (p: (typeof SUBMARKET_PRESETS)[number]) => {
    const ids = presetMembers(p);
    return ids.length > 0 && ids.every((g) => selected.includes(g));
  };
  const togglePreset = (p: (typeof SUBMARKET_PRESETS)[number]) => {
    const ids = presetMembers(p);
    setSelected((s) => (presetOn(p) ? s.filter((g) => !ids.includes(g)) : [...new Set([...s, ...ids])]));
  };
  const toggle = (g: string) => setSelected((s) => (s.includes(g) ? s.filter((x) => x !== g) : [...s, g]));

  const zoomToSelection = () => {
    const m = map.current;
    if (!m || !areaFc || !selected.length) return;
    const b = new mapboxgl.LngLatBounds();
    for (const f of areaFc.features) if (selected.includes(f.properties.geoid)) walk(f.geometry.coordinates, (c) => b.extend(c as [number, number]));
    if (!b.isEmpty()) m.fitBounds(b, { padding: 60, duration: 700 });
  };

  const grouped = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = areas.filter((a) => !q || a.base.toLowerCase().includes(q));
    const by = new Map<string, AreaRow[]>();
    for (const a of list) by.set(a.county, [...(by.get(a.county) ?? []), a]);
    for (const v of by.values()) v.sort((x, y) => x.base.localeCompare(y.base));
    return [...by.entries()].sort((x, y) => (y[1].reduce((s, a) => s + Number(a.population ?? 0), 0) - x[1].reduce((s, a) => s + Number(a.population ?? 0), 0)));
  }, [areas, query]);

  async function runRadius(e: React.FormEvent) {
    e.preventDefault();
    setRadiusMsg("Geocoding…");
    const r = await fetch(`/api/radius?market=${marketId}&miles=${radiusForm.miles}&address=${encodeURIComponent(radiusForm.address)}`);
    const j = await r.json();
    if (!r.ok) return setRadiusMsg(j.error ?? "Failed");
    setRadiusMsg(null);
    setRadius(j);
    map.current?.flyTo({ center: [j.center.lng, j.center.lat], zoom: 11.5 - Math.log2(Number(radiusForm.miles)), duration: 700 });
  }

  const sel = selected.map((g) => byGeoid.get(g)).filter(Boolean) as AreaRow[];

  return (
    <div className="map-shell">
      <aside className="map-side">
        <div>
          <p className="lab-eyebrow">Submarkets</p>
          <h2 className="lab-h2" style={{ fontSize: 22 }}>Pick areas to compare</h2>
          <div className="lab-gold-rule" style={{ marginTop: 10 }} />
          <p className="meta" style={{ marginTop: 10 }}>Click municipalities on the map, tick them below, or start from a preset.</p>
        </div>
        {markets.length > 1 && (
          <div className="field">
            <label htmlFor="mk">Market</label>
            <select id="mk" value={marketId} onChange={(e) => setMarketId(e.target.value)}>
              {markets.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
            </select>
          </div>
        )}
        <div className="chips" role="group" aria-label="Submarket presets">
          {SUBMARKET_PRESETS.map((p) => (
            <button key={p.id} className="chip" aria-pressed={presetOn(p)} onClick={() => togglePreset(p)} title={p.members.join(", ")}>{p.name}</button>
          ))}
        </div>
        <div className="field">
          <label htmlFor="q">Municipalities ({areas.length})</label>
          <input id="q" placeholder="Search Shorewood, Wauwatosa…" value={query} onChange={(e) => setQuery(e.target.value)} />
        </div>
        {areas.length ? (
          <ul className="area-list">
            {grouped.map(([county, list]) => (
              <li key={county}>
                <div className="county">{county}</div>
                <ul style={{ listStyle: "none", margin: 0, padding: 0 }}>
                  {list.map((a) => (
                    <li key={a.geoid}>
                      <label>
                        <input type="checkbox" checked={selected.includes(a.geoid)} onChange={() => toggle(a.geoid)} />
                        {a.base}
                        <span className="kind">{a.kind} · {fmt(a.population, "int")}</span>
                      </label>
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
        ) : <div className="notice"><strong>No municipalities loaded.</strong> Run ACS and Boundaries on the <a href="/data">Data</a> page.</div>}
        <div style={{ display: "flex", gap: 12 }}>
          <button className="lab-btn lab-btn-primary lab-btn-sm" disabled={!selected.length} onClick={zoomToSelection}>Zoom to selection</button>
          <button className="lab-btn lab-btn-outline lab-btn-sm" disabled={!selected.length} onClick={() => setSelected([])}>Clear</button>
        </div>

        <div className="field">
          <label htmlFor="ly">Map layer</label>
          <select id="ly" value={layer} onChange={(e) => setLayer(e.target.value as Layer)}>
            <option value="areas">Municipalities</option>
            <option value="tracts">Census tracts</option>
            <option value="zips">ZIP rents (Zillow)</option>
            <option value="none">Outlines only</option>
          </select>
        </div>
        {layer === "areas" && (
          <div className="field">
            <label htmlFor="mt">Shade by</label>
            <select id="mt" value={metric} onChange={(e) => setMetric(e.target.value)}>
              {AREA_METRICS.map((m) => <option key={m.key} value={m.key}>{m.label}</option>)}
            </select>
            <span className="meta">{areaMetricDef(metric).source}</span>
          </div>
        )}
        {layer === "tracts" && (
          <div className="field">
            <label htmlFor="tm">Shade by</label>
            <select id="tm" value={tractMetric} onChange={(e) => setTractMetric(e.target.value)}>
              {METRICS.map((m) => <option key={m.key} value={m.key}>{m.label}</option>)}
            </select>
          </div>
        )}
        {GIS_OVERLAYS.map((o) => (
          <label key={o.id} className="check">
            <input type="checkbox" checked={overlays.includes(o.id)} onChange={(e) => setOverlays((s) => (e.target.checked ? [...s, o.id] : s.filter((x) => x !== o.id)))} /> {o.name}
          </label>
        ))}
        {!!costar?.pipeline.length && (
          <label className="check"><input type="checkbox" checked={showPipeline} onChange={(e) => setShowPipeline(e.target.checked)} /> Under construction ({costar.pipeline.filter((p) => p.lat).length} of {costar.pipeline.length} mapped, CoStar)</label>
        )}
        {sites.length > 0 && <label className="check"><input type="checkbox" checked={showSites} onChange={(e) => setShowSites(e.target.checked)} /> Show pinned sites</label>}

        <form className="card" onSubmit={runRadius} style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <h4 className="lab-h4">Radius around an address</h4>
          <input placeholder="Street address, city, WI" value={radiusForm.address} onChange={(e) => setRadiusForm({ ...radiusForm, address: e.target.value })} required />
          <select value={radiusForm.miles} onChange={(e) => setRadiusForm({ ...radiusForm, miles: e.target.value })} aria-label="Radius">
            {["1", "2", "3", "5"].map((x) => <option key={x} value={x}>{x} mile{x === "1" ? "" : "s"}</option>)}
          </select>
          <button className="lab-btn lab-btn-primary lab-btn-sm" type="submit">Summarize</button>
          {radiusMsg && <span className="meta">{radiusMsg}</span>}
        </form>
      </aside>

      <div className="map-canvas">
        {!TOKEN ? (
          <div className="empty" style={{ paddingTop: 120 }}>
            <div className="notice" style={{ maxWidth: 520, margin: "0 auto" }}>
              <strong>Mapbox token needed.</strong> Create a free public token at mapbox.com (Account → Tokens), add it as <code>NEXT_PUBLIC_MAPBOX_TOKEN</code>, and redeploy.
            </div>
          </div>
        ) : <div ref={el} style={{ position: "absolute", inset: 0 }} />}
        {hover && TOKEN && (
          <div className="map-legend" style={{ top: 12, bottom: "auto" }}>
            <HoverCard h={hover} metric={layer === "tracts" ? tractMetric : metric} />
          </div>
        )}
        {legend && TOKEN && (
          <div className="map-legend">
            <div style={{ color: "var(--foreground)", fontWeight: 600 }}>{legend.title}</div>
            <div className="ramp">{legend.colors.map((c) => <span key={c} style={{ background: c }} />)}</div>
            <div className="ends"><span>{legend.labels[0]}</span><span>{legend.labels[1]}</span></div>
            <div className="meta" style={{ marginTop: 4 }}>{metric.startsWith("costar_") && layer === "areas" ? "Source: CoStar submarkets, assigned to municipalities" : "Sources: Census ACS and TIGERweb, Zillow Research, BLS, Census BPS"}</div>
          </div>
        )}
      </div>

      <aside className="map-panel">
        {radius && <RadiusCard r={radius} onClose={() => setRadius(null)} />}
        <SelectionPanel sel={sel} all={areas} metroZ={metroZ} onRemove={toggle} />
        <CostarCard costar={costar} sel={sel} />
      </aside>
    </div>
  );
}

const f_ok = (v: number) => v > -1e8;

function walk(c: any, cb: (p: number[]) => void) {
  if (typeof c[0] === "number") cb(c);
  else for (const x of c) walk(x, cb);
}

function HoverCard({ h, metric }: { h: Record<string, any>; metric: string }) {
  if (h.__src === "zips") return <><strong>ZIP {h.zip}</strong> · {h.city ?? ""}<div>ZORI {fmt(h.zori, "usd")} · 12-mo {fmt(h.zori_yoy, "pct")}</div></>;
  const def = h.__src === "tracts" ? metricDef(metric) : areaMetricDef(metric);
  const title = h.__src === "tracts" ? `Tract ${h.geoid}` : String(h.name ?? "").split(",")[0];
  return (
    <>
      <strong style={{ color: "var(--primary)" }}>{title}</strong>
      <div>{def.label}: <strong>{fmt(h[def.key], def.fmt)}</strong></div>
      <div className="meta">Population {fmt(h.population, "int")}{h.__src === "areas" ? " · click to select" : ""}</div>
    </>
  );
}

// ---------------------------------------------------------------- selection panel
const ROWS: { key: string; label: string; fmt: "int" | "usd" | "pct" | "num"; sum?: boolean }[] = [
  { key: "population", label: "Population", fmt: "int", sum: true },
  { key: "population_growth_5yr", label: "Population, 5-yr change", fmt: "pct" },
  { key: "households", label: "Households", fmt: "int", sum: true },
  { key: "median_hh_income", label: "Median HH income", fmt: "usd" },
  { key: "median_gross_rent", label: "Median gross rent (ACS)", fmt: "usd" },
  { key: "zori", label: "Zillow rent index", fmt: "usd" },
  { key: "zori_yoy", label: "ZORI, 12-mo change", fmt: "pct" },
  { key: "median_home_value", label: "Median home value (ACS)", fmt: "usd" },
  { key: "zhvi", label: "Zillow home value", fmt: "usd" },
  { key: "renter_share", label: "Renter share", fmt: "pct" },
  { key: "rent_burden_share", label: "Rent-burdened renters", fmt: "pct" },
  { key: "vacancy_rate", label: "Housing vacancy", fmt: "pct" },
  { key: "multifamily_share", label: "Units in 5+ unit bldgs", fmt: "pct" },
  { key: "built_2010_plus_share", label: "Units built 2010+", fmt: "pct" },
  { key: "permits_5yr_total", label: "Units permitted, 5 yrs", fmt: "int", sum: true },
  { key: "permits_5yr_5_plus", label: "…in 5+ unit bldgs", fmt: "int", sum: true },
  { key: "bachelors_plus_share", label: "Bachelor's or higher", fmt: "pct" },
  { key: "median_age", label: "Median age", fmt: "num" },
  { key: "unemployment_rate", label: "Unemployment (ACS)", fmt: "pct" },
  { key: "laus_rate", label: "Unemployment (BLS, latest)", fmt: "pct" },
  { key: "mean_commute_min", label: "Mean commute, min", fmt: "num" },
];

/** Roll a set of municipalities into one: sums for counts, household-weighted averages for medians/shares/indexes. */
function combine(rows: AreaRow[]) {
  const out: Record<string, number | null> = {};
  for (const r of ROWS) {
    if (r.sum) {
      const have = rows.filter((x) => x[r.key] !== null && x[r.key] !== undefined);
      out[r.key] = have.length ? have.reduce((s, x) => s + Number(x[r.key]), 0) : null;
    } else if (r.key === "population_growth_5yr") {
      const p = rows.reduce((s, x) => s + Number(x.population ?? 0), 0), q = rows.reduce((s, x) => s + Number(x.population_prior ?? 0), 0);
      out[r.key] = p && q ? p / q - 1 : null;
    } else {
      let s = 0, n = 0;
      for (const x of rows) if (x[r.key] !== null && x[r.key] !== undefined && x.households) { s += Number(x[r.key]) * Number(x.households); n += Number(x.households); }
      out[r.key] = n ? s / n : null;
    }
  }
  return out;
}

function value(row: Record<string, any>, key: string) {
  if (key === "population_growth_5yr") return row.population && row.population_prior ? row.population / row.population_prior - 1 : row[key] ?? null;
  return row[key] ?? null;
}

function SelectionPanel({ sel, all, metroZ, onRemove }: { sel: AreaRow[]; all: AreaRow[]; metroZ: any[]; onRemove: (g: string) => void }) {
  const metro = useMemo(() => {
    const c = combine(all);
    const zo = metroZ.find((z) => z.index === "zori"), zh = metroZ.find((z) => z.index === "zhvi");
    if (zo) { c.zori = zo.value; c.zori_yoy = zo.value_12m_ago ? zo.value / zo.value_12m_ago - 1 : null; }
    if (zh) c.zhvi = zh.value;
    return c;
  }, [all, metroZ]);
  const combined = useMemo(() => combine(sel), [sel]);
  const year = all[0]?.year;
  const zMonth = sel.find((a) => a.zori_month)?.zori_month ?? metroZ.find((z) => z.index === "zori")?.month;

  if (!sel.length) {
    return (
      <div>
        <p className="lab-eyebrow">Selection</p>
        <h3 className="lab-h3">Nothing selected yet</h3>
        <div className="lab-gold-rule" style={{ margin: "10px 0 14px" }} />
        <p className="muted" style={{ marginTop: 0 }}>Select one or more municipalities to see their combined profile and a side-by-side comparison. Until then, the metro as a whole:</p>
        <Kpis c={metro} />
        <Sources year={year} zMonth={zMonth} />
      </div>
    );
  }

  const name = sel.length === 1 ? sel[0].base : `${sel.length} municipalities`;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <div>
        <p className="lab-eyebrow">Selection</p>
        <h3 className="lab-h3">{name}</h3>
        <div className="lab-gold-rule" style={{ margin: "10px 0 10px" }} />
        <div className="chips">
          {sel.map((a) => <button key={a.geoid} className="chip" aria-pressed onClick={() => onRemove(a.geoid)} title="Remove">{a.base} ×</button>)}
        </div>
      </div>
      <Kpis c={combined} vs={metro} />
      <div className="card compare">
        <h4 className="lab-h4">Side by side</h4>
        <table className="data" style={{ marginTop: 8 }}>
          <thead>
            <tr>
              <th>Metric</th>
              {sel.length > 1 && sel.slice(0, 8).map((a) => <th key={a.geoid} title={a.name}>{a.base}</th>)}
              <th>{sel.length > 1 ? "Selection" : sel[0].base}</th>
              <th>Metro</th>
            </tr>
          </thead>
          <tbody>
            {ROWS.map((r) => (
              <tr key={r.key}>
                <td>{r.label}</td>
                {sel.length > 1 && sel.slice(0, 8).map((a) => <td key={a.geoid}>{fmt(value(a, r.key), r.fmt)}</td>)}
                <td style={{ fontWeight: 600 }}>{fmt(combined[r.key], r.fmt)}</td>
                <td className="muted">{fmt(metro[r.key], r.fmt)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {sel.length > 8 && <p className="meta">Showing the first 8 columns; the Selection column covers all {sel.length}.</p>}
      </div>
      <Sources year={year} zMonth={zMonth} />
    </div>
  );
}

function Kpis({ c, vs }: { c: Record<string, number | null>; vs?: Record<string, number | null> }) {
  const tiles: [string, string, "int" | "usd" | "pct"][] = [
    ["population", "Population", "int"], ["median_hh_income", "Median HH income", "usd"],
    ["zori", "Zillow rent index", "usd"], ["renter_share", "Renter share", "pct"],
  ];
  return (
    <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
      {tiles.map(([k, label, f]) => {
        const d = vs && c[k] != null && vs[k] && k !== "population" ? Number(c[k]) / Number(vs[k]) - 1 : null;
        return (
          <div className="card kpi" key={k} style={{ padding: 12 }}>
            <div className="label">{label}</div>
            <div className="value" style={{ fontSize: 22, lineHeight: "30px" }}>{fmt(c[k], f)}</div>
            {d != null && <div className="sub"><span className={d >= 0 ? "up" : "down"}>{d >= 0 ? "▲" : "▼"} {fmt(Math.abs(d), "pct")}</span> vs metro</div>}
          </div>
        );
      })}
    </div>
  );
}

function Sources({ year, zMonth }: { year?: number; zMonth?: string | null }) {
  return (
    <p className="meta" style={{ margin: 0 }}>
      {year ? `Census ACS ${year - 4}–${year} 5-year estimates by county subdivision. ` : ""}
      {zMonth ? `Zillow ZORI/ZHVI ${zMonth.slice(0, 7)} (city level; not every municipality is covered). ` : ""}
      Census Building Permits Survey; BLS LAUS for cities of 25,000+. Multi-area figures for medians are household-weighted averages, not true medians.
    </p>
  );
}

function RadiusCard({ r, onClose }: { r: Radius; onClose: () => void }) {
  const t = r.totals ?? {};
  return (
    <div className="card">
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
        <h4 className="lab-h4">{r.radius_miles}-mile radius</h4>
        <button className="link-btn" onClick={onClose}>Close</button>
      </div>
      <div className="meta">{r.address ?? `${r.center.lat.toFixed(4)}, ${r.center.lng.toFixed(4)}`} · {r.tracts} tracts</div>
      {r.totals ? (
        <dl className="kv">
          <dt>Population</dt><dd>{fmt(t.population, "int")}</dd>
          <dt>Households</dt><dd>{fmt(t.households, "int")}</dd>
          <dt>Median HH income*</dt><dd>{fmt(t.median_hh_income, "usd")}</dd>
          <dt>Median gross rent*</dt><dd>{fmt(t.median_gross_rent, "usd")}</dd>
          <dt>Renter share</dt><dd>{fmt(t.renter_share, "pct")}</dd>
          <dt>Rent-burdened</dt><dd>{fmt(t.rent_burden_share, "pct")}</dd>
          <dt>Vacancy</dt><dd>{fmt(t.vacancy_rate, "pct")}</dd>
          <dt>Units in 5+ unit bldgs</dt><dd>{fmt(t.multifamily_share, "pct")}</dd>
          <dt>Bachelor's or higher</dt><dd>{fmt(t.bachelors_plus_share, "pct")}</dd>
        </dl>
      ) : <div className="empty">No tracts inside this radius.</div>}
      <p className="meta" style={{ marginBottom: 0 }}>{r.source}. *Household-weighted average of tract medians.</p>
    </div>
  );
}

function esc(s: string) {
  return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
}
