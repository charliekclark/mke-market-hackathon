"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";

type R = { source: string; market: string; status: string; rows: number; message: string };

export function IngestPanel({ markets, sources }: { markets: { id: string; name: string }[]; sources: { id: string; name: string }[] }) {
  const router = useRouter();
  const [secret, setSecret] = useState("");
  const [market, setMarket] = useState(markets[0]?.id ?? "");
  const [running, setRunning] = useState<string | null>(null);
  const [results, setResults] = useState<R[]>([]);

  async function run(source: string) {
    setRunning(source);
    try {
      // One request per source keeps each call inside the serverless time limit.
      const list = source === "all" ? ["acs", "boundaries", "zillow", "permits", "laus", "fmr"] : [source];
      for (const s of list) {
        setRunning(s);
        const r = await fetch(`/api/ingest?source=${s}&market=${market}`, { method: "POST", headers: { "x-ingest-secret": secret } });
        const j = await r.json();
        setResults((prev) => [...(j.results ?? [{ source: s, market, status: "error", rows: 0, message: j.error ?? r.statusText }]), ...prev]);
      }
    } finally {
      setRunning(null);
      router.refresh();
    }
  }

  return (
    <div className="card" style={{ display: "flex", flexDirection: "column", gap: "var(--space-3)" }}>
      <div className="toolbar" style={{ justifyContent: "flex-start", alignItems: "flex-end" }}>
        <div className="field">
          <label htmlFor="sec">Ingest secret</label>
          <input id="sec" type="password" value={secret} onChange={(e) => setSecret(e.target.value)} placeholder="INGEST_SECRET" />
        </div>
        <div className="field">
          <label htmlFor="mk2">Market</label>
          <select id="mk2" value={market} onChange={(e) => setMarket(e.target.value)}>
            {markets.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
          </select>
        </div>
        <button className="lab-btn lab-btn-primary lab-btn-sm" disabled={!secret || !!running} onClick={() => run("all")}>Load everything</button>
      </div>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        {sources.map((s) => (
          <button key={s.id} className="lab-btn lab-btn-outline lab-btn-sm" disabled={!secret || !!running} onClick={() => run(s.id)}>
            {running === s.id ? "Loading…" : s.name}
          </button>
        ))}
      </div>
      <p className="meta" style={{ margin: 0 }}>Run in order: ACS, then boundaries, then the rest. Zillow also loads ZIP boundaries. Each source takes 5–90 seconds.</p>
      {results.length > 0 && (
        <ul className="meta" style={{ margin: 0, paddingLeft: 18 }}>
          {results.map((r, i) => <li key={i}><strong>{r.source}</strong> · {r.market} · {r.status} · {r.message}</li>)}
        </ul>
      )}
    </div>
  );
}
