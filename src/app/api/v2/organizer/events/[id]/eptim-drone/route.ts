import { NextRequest, NextResponse } from "next/server";
import { getOrganizerSession } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { ARENAS, arenaMonitor } from "@/lib/arena-score-sync";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// GET — the event's Eptim Drone competitions: teams registered per challenge, with progress and score
export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await getOrganizerSession();
  if (!session) return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });
  if (!ARENAS.drone.client.configured())
    return NextResponse.json({ error: "Eptim Drone belum dikonfigurasi (EPTIMDRONE_BASE_URL / EPTIMDRONE_API_KEY)." }, { status: 503 });

  const { id: eventId } = await params;
  const event = await db.event.findUnique({ where: { id: eventId }, select: { id: true } });
  if (!event) return NextResponse.json({ error: "NOT_FOUND" }, { status: 404 });

  return NextResponse.json(
    { ...(await arenaMonitor("drone", eventId)), fetchedAt: new Date().toISOString() },
    { headers: { "Cache-Control": "no-store" } },
  );
}
