import { NextRequest, NextResponse } from "next/server";
import { organizerActor } from "@/lib/ai";
import { geocodeHintText, geocodeOutreach } from "@/lib/outreach/geocode";
import { requireOutreachUser } from "@/lib/outreach/server";

// POST { name?, location?, address?, city?, state? } → { data: OutreachGeocode }
export async function POST(req: NextRequest) {
  const user = await requireOutreachUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const s = (k: string) => (typeof b[k] === "string" ? (b[k] as string).slice(0, 300) : null);
  const hint = { name: s("name"), location: s("location"), address: s("address"), city: s("city"), state: s("state") };
  if (!geocodeHintText(hint)) return NextResponse.json({ error: "Enter a location or address first." }, { status: 400 });
  try {
    return NextResponse.json({ data: await geocodeOutreach(hint, organizerActor(user)) });
  } catch (e) {
    console.error("[outreach] AI location failed:", e);
    const msg = e instanceof Error && e.message === "AI_UNAVAILABLE" ? "AI is not configured." : "AI lookup failed. Try again.";
    return NextResponse.json({ error: msg }, { status: 502 });
  }
}
