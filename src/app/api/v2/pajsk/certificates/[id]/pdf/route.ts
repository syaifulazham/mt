import { NextRequest, NextResponse } from "next/server";
import { auth as clerkAuth } from "@clerk/nextjs/server";
import { db } from "@/lib/db";
import { getOrganizerSession } from "@/lib/auth/session";
import { getParticipantSession } from "@/lib/auth/participant-session";
import { managerMaySee, participantMaySee } from "@/lib/pajsk/access";
import { refreshRow, rowToEntry } from "@/lib/pajsk/entries";
import { pajskFilename, renderPajskPdf, verifyUrlFor } from "@/lib/pajsk/render";
import { publicOrigin } from "@/lib/pajsk/http";
import { certGate } from "@/lib/survey/cert-gate";

export const dynamic = "force-dynamic";

/**
 * GET — a PAJSK certificate, rendered in memory (never written to disk).
 * Access: organizers; the participant it belongs to; a manager of that
 * participant's contingent — each subject to the PAJSK (Beta) access switch.
 * The id is the row id, not the verification code, and no name or IC is in the URL.
 */
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const stored = await db.pajskCertificate.findUnique({ where: { id }, select: { participantId: true } });
  if (!stored) return NextResponse.json({ error: "NOT_FOUND" }, { status: 404 });
  const viewer = await allowedAs(stored.participantId);
  if (!viewer) return NextResponse.json({ error: "FORBIDDEN" }, { status: 403 });
  // A survey marked "answer before the next certificate download" comes first.
  if (viewer !== "ORGANIZER") {
    const gated = await certGate(req, viewer.type, viewer.id);
    if (gated) return gated;
  }

  // Re-derive first so the PDF never prints marks the certificates no longer support.
  const fresh = await refreshRow(id);
  if (!fresh?.rules) return NextResponse.json({ error: "NO_RULES" }, { status: 409 });
  if (fresh.row.status !== "VALID") return NextResponse.json({ error: "WITHDRAWN" }, { status: 410 });

  const entry = rowToEntry(fresh.rules, fresh.row);
  const bytes = await renderPajskPdf(entry, fresh.rules, verifyUrlFor(entry.code, publicOrigin(req)));
  return new NextResponse(bytes as unknown as BodyInit, {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `${req.nextUrl.searchParams.get("inline") === "1" ? "inline" : "attachment"}; filename="${pajskFilename(fresh.rules, entry)}"`,
      "Content-Length": String(bytes.length),
      "Cache-Control": "private, no-store",
      "X-Robots-Tag": "noindex, nofollow",
    },
  });
}

type Viewer = "ORGANIZER" | { type: "PARTICIPANT" | "MANAGER"; id: string };

async function allowedAs(participantId: string): Promise<Viewer | null> {
  if (await getOrganizerSession()) return "ORGANIZER";

  const participant = await getParticipantSession();
  if (participant && participant.participantId === participantId && await participantMaySee(participant.contingentId))
    return { type: "PARTICIPANT", id: participant.participantId };

  const { userId } = await clerkAuth();
  if (!userId) return null;
  const manager = await db.managerProfile.findUnique({
    where: { clerkUserId: userId },
    select: { id: true, email: true, contingentManagers: { where: { status: "ACTIVE" }, select: { contingentId: true } } },
  });
  if (!manager || !(await managerMaySee(manager.email))) return null;
  const p = await db.participant.findUnique({ where: { id: participantId }, select: { contingentId: true } });
  return p && manager.contingentManagers.some(c => c.contingentId === p.contingentId) ? { type: "MANAGER", id: manager.id } : null;
}
