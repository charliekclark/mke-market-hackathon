import { getCostar } from "@/lib/costar";
import { DEFAULT_MARKET } from "@/config/region";
import { MarketReport } from "@/components/MarketReport";

export const dynamic = "force-dynamic";

export default async function Page() {
  const costar = await getCostar(DEFAULT_MARKET);
  return (
    <div className="page">
      <div className="page-head">
        <p className="lab-eyebrow">Market report · CoStar</p>
        <h2 className="lab-h2" style={{ marginTop: 8 }}>Milwaukee multifamily</h2>
        <span className="lab-gold-rule" />
        <p className="lab-lead lab-muted">
          Vacancy, asking rents, supply, sales and the construction pipeline from CoStar&apos;s Milwaukee multifamily market report
          {costar.trends_as_of ? ` (as of ${costar.trends_as_of})` : ""}, with submarket comparisons across Wisconsin.
        </p>
      </div>
      {costar.submarkets.length || costar.trends.length ? <MarketReport c={costar} /> : (
        <div className="notice"><strong>No CoStar data loaded.</strong> Upload a CoStar submarket export on the <a href="/data">Data</a> page.</div>
      )}
    </div>
  );
}
