import { createClient } from "@supabase/supabase-js";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;
/** Postgres schema holding this app's tables (lets it share a Supabase project with other apps). */
export const DB_SCHEMA = process.env.NEXT_PUBLIC_SUPABASE_SCHEMA || "mke";

/** Read-only client (RLS allows select on every table in the schema). */
export const supabase = createClient(url, anon, { auth: { persistSession: false }, db: { schema: DB_SCHEMA } });

export type Market = {
  id: string;
  name: string;
  state_fips: string;
  county_fips: string[];
  cbsa_code: string | null;
  zillow_metro: string | null;
  center_lng: number;
  center_lat: number;
  zoom: number;
};

export type Site = {
  id: string;
  name: string;
  brand: string | null;
  segment: string | null;
  address: string | null;
  lat: number;
  lng: number;
  market_id: string | null;
  notes: string | null;
};

export async function getMarkets(): Promise<Market[]> {
  const { data, error } = await supabase.from("markets").select("*").order("sort");
  if (error) throw error;
  return data as Market[];
}

/** Server-only: writes go through secret-gated security-definer functions. */
export async function rpc<T = unknown>(fn: string, args: Record<string, unknown>): Promise<T> {
  const secret = process.env.INGEST_SECRET;
  if (!secret) throw new Error("INGEST_SECRET is not set");
  const { data, error } = await supabase.rpc(fn, { p_secret: secret, ...args });
  if (error) throw new Error(`${fn}: ${error.message}`);
  return data as T;
}
