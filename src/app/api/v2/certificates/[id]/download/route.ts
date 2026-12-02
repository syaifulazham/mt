import { NextRequest, NextResponse } from "next/server";
import { auth as clerkAuth } from "@clerk/nextjs/server";
import { getOrganizerSession } from "@/lib/auth/session";
import { getParticipantSession } from "@/lib/auth/participant-session";
import { db } from "@/lib/db";
import { certConfigSchema } from "@/lib/certificates/config-schema";
import { certificateFilename, renderCertificatePdf } from "@/lib/certificates/render";
import { managerOwnsByIc, portalMayServe } from "@/lib/certificates/portal";
import { getCertDistribution } from "@/lib/certificates/distribution";
import { certGate } from "@/lib/survey/cert-gate";

/**
 * GET — renders the certificate in memory and streams it.
 *
 * No disk writes and no cache directory: mt25 accumulated 135 GB of generated
 * PDFs before moving to on-demand rendering.
 *
 * Access: organizer (any), participant (own), manager (own contingent's).
 * Public access goes through /verify/<uniqueCode>, never through this route —
 * ids are not secrets but they are not verification either.
 */
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;

  const certificate = await db.certificate.findUnique({
    where: { id },
    include: {
      season:          { select: { code: true, name: true, year: true, archivedAt: true } },
      templateVersion: { include: { template: { select: { name: true } } } },
    },
  });
  if (!certificate) return NextResponse.json({ error: "NOT_FOUND" }, { status: 404 });
  if (certificate.revokedAt)
    return NextResponse.json({ error: "REVOKED", reason: certificate.revokedReason }, { status: 410 });

  const viewer = await allowedAs(certificate.participantId, certificate.contingentId, certificate.meta, certificate.status,
                                 !!certificate.season.archivedAt, certificate.recipientIc, certificate.recipientType);
  if (!viewer) return NextResponse.json({ error: "FORBIDDEN" }, { status: 403 });
  // A survey marked "answer before the next certificate download" comes first.
  if (viewer !== "ORGANIZER") {
    const gated = await certGate(req, viewer.type, viewer.id);
    if (gated) return gated;
  }

  const parsed = certConfigSchema.safeParse(certificate.templateVersion.configuration);
  if (!parsed.success) return NextResponse.json({ error: "INVALID_TEMPLATE_CONFIG" }, { status: 500 });

  const { bytes, warnings } = await renderCertificatePdf({
    config:    parsed.data,
    baseAsset: { url: certificate.templateVersion.baseAssetUrl, type: certificate.templateVersion.baseAssetType },
    data:      { ...certificate, season: certificate.season },
    appUrl:    process.env.NEXT_PUBLIC_APP_URL,
  });
  for (const w of warnings)
    console.warn(`[certificate ${certificate.serialNumber}] ${w.elementId}: ${w.message}`);

  const filename = certificateFilename(
    certificate.season.code, certificate.templateVersion.template.name, certificate.serialNumber,
  );

  return new NextResponse(bytes as unknown as BodyInit, {
    headers: {
      "Content-Type":        "application/pdf",
      // ?inline=1 opens it in the browser (review) instead of saving it
      "Content-Disposition": `${req.nextUrl.searchParams.get("inline") === "1" ? "inline" : "attachment"}; filename="${filename}"`,
      "Content-Length":      String(bytes.length),
      "Cache-Control":       "private, no-store",
    },
  });
}

// Organizers always; participants and managers only for certificates that are
// distributed to their portal (Certificates → Distribution + the generator's level).
// Returns who the certificate is being served to (for the survey gate), or null.
type Viewer = "ORGANIZER" | { type: "PARTICIPANT" | "MANAGER"; id: string };

async function allowedAs(
  participantId: string | null, contingentId: string | null, meta: unknown, status: string,
  archivedSeason: boolean, recipientIc: string | null, recipientType: string,
): Promise<Viewer | null> {
  if (await getOrganizerSession()) return "ORGANIZER";

  // A browser can hold a participant session and a manager (Clerk) session at
  // once: a participant miss falls through to the manager check instead of
  // refusing outright.
  const participant = await getParticipantSession();
  if (participant) {
    // Past seasons (e.g. 2025, imported from mt25) carry no participant id: match by IC.
    let own: boolean;
    if (archivedSeason) {
      const mine = (participant.ic ?? "").replace(/\D/g, "");
      own = status === "READY" && mine.length >= 6 && mine === (recipientIc ?? "").replace(/\D/g, "")
        && (await getCertDistribution()).participant;
    } else {
      own = !!participantId && participant.participantId === participantId && await portalMayServe("participant", meta, status);
    }
    if (own) return { type: "PARTICIPANT", id: participant.participantId };
  }

  const { userId } = await clerkAuth();
  if (userId) {
    const manager = await db.managerProfile.findUnique({
      where:  { clerkUserId: userId },
      select: { id: true, contingentManagers: { select: { contingentId: true } } },
    });
    if (!manager) return null;
    const ids = manager.contingentManagers.map((cm) => cm.contingentId);
    const asManager = { type: "MANAGER", id: manager.id } as const;
    // Past seasons (e.g. 2025, imported from mt25) have no distribution level and
    // usually no contingent id: they are matched to the manager's participants by IC.
    let ok: boolean;
    if (archivedSeason)
      ok = status === "READY" && (await getCertDistribution()).manager
        && (ids.includes(contingentId ?? "") || await managerOwnsByIc(ids, recipientIc));
    // Trainer and school / contingent certificates have no distribution level: the manager-portal switch alone decides
    else if (recipientType === "TRAINER" || recipientType === "CONTINGENT")
      ok = status === "READY" && ids.includes(contingentId ?? "") && (await getCertDistribution()).manager;
    else ok = ids.includes(contingentId ?? "") && await portalMayServe("manager", meta, status);
    return ok ? asManager : null;
  }

  return null;
}
