"use client";
import { usePathname, useRouter } from "next/navigation";

export function MarketPicker({ markets, value }: { markets: { id: string; name: string }[]; value: string }) {
  const router = useRouter();
  const path = usePathname();
  return (
    <div className="field">
      <label htmlFor="market">Market</label>
      <select id="market" value={value} onChange={(e) => router.push(`${path}?market=${e.target.value}`)}>
        {markets.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
      </select>
    </div>
  );
}
