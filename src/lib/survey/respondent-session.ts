import { auth } from "@clerk/nextjs/server";
import { db } from "@/lib/db";
import { getParticipantSession } from "@/lib/auth/participant-session";
import type { Respondent } from "./respond";

/** The signed-in manager / participant as a survey respondent. */
export async function managerRespondent(): Promise<Respondent | null> {
  const { userId } = await auth();
  if (!userId) return null;
  const m = await db.managerProfile.findUnique({ where: { clerkUserId: userId }, select: { id: true, name: true, deletedAt: true } });
  return m && !m.deletedAt ? { type: "MANAGER", id: m.id, name: m.name } : null;
}

export async function participantRespondent(): Promise<Respondent | null> {
  const s = await getParticipantSession();
  return s ? { type: "PARTICIPANT", id: s.participantId, name: s.name } : null;
}
