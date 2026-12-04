import { NextRequest, NextResponse } from "next/server";
import { rpc, supabase } from "@/lib/supabase";
import { geocode } from "@/lib/radius";

export const dynamic = "force-dynamic";

export async function GET() {
  const { data, error } = await supabase.from("sites").select("*").order("name");
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json(data);
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    if (!body.name) throw new Error("name is required");
    let { lat, lng, address } = body;
    if ((lat === undefined || lng === undefined || lat === "" || lng === "") && address) ({ lat, lng, address } = await geocode(address));
    if (lat === undefined || lng === undefined) throw new Error("Give an address or lat/lng");
    const id = await rpc<string>("add_site", { p_site: { ...body, lat: Number(lat), lng: Number(lng), address } });
    return NextResponse.json({ id });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 400 });
  }
}

export async function DELETE(req: NextRequest) {
  const id = req.nextUrl.searchParams.get("id");
  if (!id) return NextResponse.json({ error: "id required" }, { status: 400 });
  await rpc("delete_site", { p_id: id });
  return NextResponse.json({ ok: true });
}
