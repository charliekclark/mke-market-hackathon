import { getMarkets } from "@/lib/supabase";
import { getMarketSummary } from "@/lib/data";
import { MarketPicker } from "@/components/MarketPicker";
import { Dashboard } from "@/components/Dashboard";

export const revalidate = 600;

export default async function Page({ searchParams }: { searchParams: Promise<{ market?: string }> }) {
  const { market } = await searchParams;
  const markets = await getMarkets();
  const id = market && markets.some((m) => m.id === market) ? market : markets[0]?.id;
  const summary = id ? await getMarketSummary(id) : null;

  return (
    <div className="page">
      <div className="page-head">
        <p className="lab-eyebrow">Metro dashboard</p>
        <h2 className="lab-h2" style={{ marginTop: 8 }}>{summary?.market.name ?? "Market overview"}</h2>
        <span className="lab-gold-rule" />
        <p className="lab-lead lab-muted">
          Demographics, rents, jobs and housing supply by county, assembled from public sources. For individual municipalities, use the Submarkets map.
        </p>
        {markets.length > 1 && (
          <div className="toolbar" style={{ marginTop: "var(--space-4)" }}>
            <MarketPicker markets={markets} value={id ?? ""} />
          </div>
        )}
      </div>
      {summary ? <Dashboard s={summary} /> : <div className="empty">No markets configured.</div>}
    </div>
  );
}
