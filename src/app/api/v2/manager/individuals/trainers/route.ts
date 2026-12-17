import { NextRequest, NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { db } from "@/lib/db";

/**
 * POST /api/v2/manager/individuals/trainers
 * Body: { eventId, competitionId, trainerId, action: "assign" | "remove" }
 *
 * Bulk trainer link for one competition of one event: assigns the trainer to
 * (or removes them from) every individual entry of the trainer's own contingent
 * in that competition. An individual entry is a one-person team (see
 * src/lib/individualEntry.ts), so this writes ordinary team_trainers rows —
 * the same rows the Teams page writes and Pencapaian Jurulatih certificates read.
 *
 * Per-entry changes use the existing /api/v2/manager/teams/[id]/trainers routes.
 */
export async function POST(req: NextRequest) {
  const { userId } = await auth();
  if (!userId) return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });

  const body = await req.json().catch(() => null);
  const { eventId, competitionId, trainerId, action } = (body ?? {}) as Record<string, unknown>;
  if (typeof eventId !== "string" || typeof competitionId !== "string" || typeof trainerId !== "string"
      || (action !== "assign" && action !== "remove"))
    return NextResponse.json({ error: "INVALID_INPUT" }, { status: 400 });

  const manager = await db.managerProfile.findUnique({
    where:   { clerkUserId: userId },
    include: { contingentManagers: { where: { status: "ACTIVE" }, select: { contingentId: true } } },
  });
  if (!manager) return NextResponse.json({ error: "PROFILE_NOT_FOUND" }, { status: 404 });
  const contingentIds = manager.contingentManagers.map((cm) => cm.contingentId);

  const trainer = await db.trainer.findUnique({ where: { id: trainerId }, select: { contingentId: true } });
  if (!trainer) return NextResponse.json({ error: "TRAINER_NOT_FOUND" }, { status: 404 });
  if (!contingentIds.includes(trainer.contingentId))
    return NextResponse.json({ error: "FORBIDDEN" }, { status: 403 });

  const teams = await db.team.findMany({
    where: {
      contingentId:  trainer.contingentId,
      competitionId,
      competition:   { participationType: "INDIVIDUAL" },
      teamEvents:    { some: { eventId } },
    },
    select: { id: true },
  });
  const teamIds = teams.map((t) => t.id);

  if (action === "assign") {
    const { count } = await db.teamTrainer.createMany({
      data: teamIds.map((teamId) => ({ teamId, trainerId })),
      skipDuplicates: true,
    });
    return NextResponse.json({ success: true, entries: teamIds.length, changed: count });
  }
  const { count } = await db.teamTrainer.deleteMany({ where: { trainerId, teamId: { in: teamIds } } });
  return NextResponse.json({ success: true, entries: teamIds.length, changed: count });
}
