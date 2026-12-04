import { getMarkets } from "@/lib/supabase";
import { Explorer } from "@/components/Explorer";

export const revalidate = 600;

export default async function Page({ searchParams }: { searchParams: Promise<{ market?: string }> }) {
  const { market } = await searchParams;
  const markets = await getMarkets();
  const id = market && markets.some((m) => m.id === market) ? market : markets[0]?.id;
  if (!id) return <div className="page"><div className="notice"><strong>No markets configured.</strong> Run <code>supabase/schema.sql</code> in your Supabase project.</div></div>;
  return <Explorer markets={markets} initialMarket={id} />;
}
