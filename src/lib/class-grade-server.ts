import { db } from "@/lib/db";
import { gradeOf, highestGrade, type ClassGrade } from "@/lib/class-grade";

/** Each participant's class grade, by participant id. */
export async function gradesByParticipant(ids: string[]): Promise<Map<string, ClassGrade>> {
  const uniq = [...new Set(ids)];
  if (!uniq.length) return new Map();
  const rows = await db.participant.findMany({ where: { id: { in: uniq } }, select: { id: true, eduLevel: true, classGrade: true } });
  return new Map(rows.map(p => [p.id, gradeOf(p.eduLevel, p.classGrade)]));
}

/** Each team's grade (its highest member's), by team id. */
export async function gradesByTeam(teamIds: string[]): Promise<Map<string, ClassGrade>> {
  const uniq = [...new Set(teamIds)];
  if (!uniq.length) return new Map();
  const members = await db.teamMember.findMany({ where: { teamId: { in: uniq } }, select: { teamId: true, participantId: true } });
  const grades = await gradesByParticipant(members.map(m => m.participantId));
  const byTeam = new Map<string, ClassGrade[]>();
  for (const m of members) {
    const g = grades.get(m.participantId);
    if (g) byTeam.set(m.teamId, [...(byTeam.get(m.teamId) ?? []), g]);
  }
  return new Map(uniq.map(t => [t, highestGrade(byTeam.get(t) ?? [])]));
}
