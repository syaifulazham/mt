import { NextRequest, NextResponse } from "next/server";
import { getOrganizerSession } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { BATCH_SIZE, issueBatch, resolveRecipients, type GeneratorConfig, type GeneratorSource } from "@/lib/certificates/generator";

export const dynamic = "force-dynamic";
export const maxDuration = 300;
const WRITE_ROLES = ["SUPER_ADMIN", "ADMIN"];
/** Every recipient of a generator, in one pass (the filter below keeps a handful). */
const ALL = 1_000_000;

/**
 * "Regenerate by request" — certificates of chosen generators for one
 * contingent or one participant only.
 *
 * GET ?q=… — contingents (name / short name) and participants (name / IC)
 * matching the search, for the picker.
 */
export async function GET(req: NextRequest) {
  const session = await getOrganizerSession();
  if (!session) return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });
  if (!WRITE_ROLES.includes(session.role)) return NextResponse.json({ error: "FORBIDDEN" }, { status: 403 });
  const q = req.nextUrl.searchParams.get("q")?.trim() ?? "";
  if (q.length < 2) return NextResponse.json({ contingents: [], participants: [] });

  const [contingents, participants] = await Promise.all([
    db.contingent.findMany({
      where: { OR: [{ name: { contains: q, mode: "insensitive" } }, { shortName: { contains: q, mode: "insensitive" } }] },
      select: {
        id: true, name: true, shortName: true,
        state: { select: { name: true } }, school: { select: { state: { select: { name: true } } } },
        higherInstitution: { select: { state: { select: { name: true } } } },
        _count: { select: { participants: true } },
      },
      orderBy: { name: "asc" }, take: 15,
    }),
    db.participant.findMany({
      where: { OR: [{ name: { contains: q, mode: "insensitive" } }, { ic: { contains: q.replace(/-/g, "") } }, { ic: { contains: q } }] },
      select: { id: true, name: true, ic: true, contingent: { select: { id: true, name: true } } },
      orderBy: { name: "asc" }, take: 15,
    }),
  ]);
  return NextResponse.json({
    contingents: contingents.map(c => ({
      id: c.id, name: c.name, shortName: c.shortName, participants: c._count.participants,
      stateName: c.state?.name ?? c.school?.state?.name ?? c.higherInstitution?.state?.name ?? null,
    })),
    participants: participants.map(p => ({ id: p.id, name: p.name, ic: p.ic, contingentId: p.contingent.id, contingentName: p.contingent.name })),
  }, { headers: { "Cache-Control": "no-store" } });
}

/**
 * POST { jobId, contingentId? | participantId?, refresh? } — run one generator
 * for that contingent's / participant's recipients only. Recipients already
 * issued are skipped, or with `refresh` rewritten from current data (serials
 * unchanged) — the same rules as the generator's own "Jana".
 */
export async function POST(req: NextRequest) {
  const session = await getOrganizerSession();
  if (!session) return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });
  if (!WRITE_ROLES.includes(session.role)) return NextResponse.json({ error: "FORBIDDEN" }, { status: 403 });

  const { jobId, contingentId, participantId, refresh = false } = await req.json().catch(() => ({})) as
    { jobId?: string; contingentId?: string; participantId?: string; refresh?: boolean };
  if (!jobId || (!contingentId === !participantId))
    return NextResponse.json({ error: "Pilih satu kontinjen atau satu peserta." }, { status: 400 });
  const job = await db.certGeneratorJob.findUnique({ where: { id: jobId } });
  if (!job) return NextResponse.json({ error: "NOT_FOUND" }, { status: 404 });
  const cfg = job.config as GeneratorConfig;

  try {
    const { rows } = await resolveRecipients(job.source as GeneratorSource, cfg, 0, ALL);
    const mine = rows.filter(r => participantId ? r.participantId === participantId : r.contingentId === contingentId);
    let created = 0, skipped = 0, updated = 0;
    for (let i = 0; i < mine.length; i += BATCH_SIZE) {
      const r = await issueBatch({
        jobId, templateId: job.templateId, rows: mine.slice(i, i + BATCH_SIZE), createdBy: session.id, refresh,
        distributionLevel: cfg.distributionLevel,
      });
      created += r.created; skipped += r.skipped; updated += r.updated;
    }
    if (created) await db.certGeneratorJob.update({ where: { id: jobId }, data: { created: { increment: created } } });
    console.warn(`[certificates] ${session.name || session.email} regenerated job ${jobId} for ${participantId ? `participant ${participantId}` : `contingent ${contingentId}`}: ${mine.length} matched, ${created} new, ${updated} refreshed`);
    return NextResponse.json({ matched: mine.length, created, skipped, updated });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Gagal menjana" }, { status: 500 });
  }
}
