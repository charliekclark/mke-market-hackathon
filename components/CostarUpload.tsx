"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";

export function CostarUpload() {
  const router = useRouter();
  const [secret, setSecret] = useState("");
  const [asOf, setAsOf] = useState(new Date().toISOString().slice(0, 10));
  const [file, setFile] = useState<File | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!file) return;
    setBusy(true); setMsg(null);
    try {
      const r = await fetch("/api/costar/import", { method: "POST", headers: { "content-type": "application/json", "x-ingest-secret": secret }, body: JSON.stringify({ csv: await file.text(), as_of: asOf }) });
      const j = await r.json();
      setMsg(r.ok ? j.message : `Error: ${j.error}`);
      if (r.ok) router.refresh();
    } finally { setBusy(false); }
  }

  return (
    <form className="card" onSubmit={submit} style={{ display: "flex", flexDirection: "column", gap: "var(--space-3)" }}>
      <div className="toolbar" style={{ justifyContent: "flex-start" }}>
        <div className="field"><label htmlFor="cs-sec">Ingest secret</label><input id="cs-sec" type="password" value={secret} onChange={(e) => setSecret(e.target.value)} /></div>
        <div className="field"><label htmlFor="cs-date">As of</label><input id="cs-date" type="date" value={asOf} onChange={(e) => setAsOf(e.target.value)} /></div>
        <div className="field"><label htmlFor="cs-file">CoStar submarket export (.csv)</label><input id="cs-file" type="file" accept=".csv,text/csv" onChange={(e) => setFile(e.target.files?.[0] ?? null)} /></div>
        <button className="lab-btn lab-btn-primary lab-btn-sm" disabled={!secret || !file || busy}>{busy ? "Loading…" : "Upload"}</button>
      </div>
      <p className="meta" style={{ margin: 0 }}>
        In CoStar: Multifamily → Markets/Submarkets → Geography List → export. Expected columns include Submarket, Market, Vacancy Rate, Market Asking Rent/Unit,
        Inventory Units, 12 Mo Absorption Units, Under Constr Units and Market Cap Rate. The newest as-of date is what the app shows.
      </p>
      {msg && <p className="meta" style={{ margin: 0 }}>{msg}</p>}
    </form>
  );
}
