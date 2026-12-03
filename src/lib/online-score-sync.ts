import { randomBytes, randomInt } from "crypto";
import { db } from "@/lib/db";
import { contingentStateId, judgingLocked, taskLockMap, teamLocked } from "@/lib/judgingStatus";
import { scoreTemplateMapping, type ScoreItem, type SourceLabels } from "@/lib/online-score-template";

/**
 * The part of an online platform's "Selaraskan keputusan" that does not depend
 * on the platform (Eptim CSI, Eptim FC-1, Eptim Drone): the judging task the
 * scores go through, which template it uses, and writing the desired scores.
 *
 * Scores are written through the competition's own judging task labelled with
 * the platform's sync label, on the template the organizer chose. Each run
 * rewrites that task's scores — diffed on (task, team, criterion), so
 * re-running never duplicates — and clears a team's score once the platform no
 * longer has a result for it. Teams whose state (or the task) is locked are
 * left as they were.
 */

export const WRITE_ROLES = ["SUPER_ADMIN", "ADMIN"];

export const CRITERIA_SELECT = {
  id: true, name: true, type: true, order: true, minScore: true, maxScore: true, maxTime: true,
} as const;

/** The fields of an event-competition the shared sync needs. */
export type SyncEc = {
  id: string; eventId: string; competitionId: string;
  judgingStatus: string; judgingMethod: string; configLockedAt: Date | null;
  judgingTemplates: { judgingTemplateId: string }[];
};

/** Every template with why it can't hold the results (null = it can). */
export async function templatesWithFit(items: ScoreItem[], labels: SourceLabels) {
  const templates = await db.judgingTemplate.findMany({
    select: { id: true, name: true, code: true, description: true, criterions: { select: CRITERIA_SELECT } },
    orderBy: { name: "asc" },
  });
  return templates.map(t => {
    const m = scoreTemplateMapping(t.criterions, items, labels);
    return { ...t, fit: m.ok ? null : m.reason, mapping: m };
  });
}

/** The competition's sync task, if any. */
export function findSyncTask(ecId: string, label: string) {
  return db.judgingTask.findFirst({
    where: { eventCompetitionId: ecId, label },
    select: {
      id: true, label: true, status: true, completedAt: true, updatedAt: true, judgingTemplateId: true,
      judgingTemplate: { select: { id: true, name: true, code: true } },
      _count: { select: { scores: true } },
    },
    orderBy: { createdAt: "asc" },
  });
}

/**
 * The template the sync writes with: the sync task's, while it is still
 * assigned and fits; else the first assigned template that fits.
 */
export function effectiveTemplateId(
  ec: Pick<SyncEc, "judgingTemplates">, fits: { id: string; fit: string | null }[], syncTemplateId: string | null,
): string | null {
  const assigned = ec.judgingTemplates.map(t => t.judgingTemplateId);
  const ok = new Set(fits.filter(t => !t.fit).map(t => t.id));
  if (syncTemplateId && assigned.includes(syncTemplateId) && ok.has(syncTemplateId)) return syncTemplateId;
  return assigned.find(id => ok.has(id)) ?? null;
}

const PASSCODE_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

/**
 * Make the sync task use `templateId` (assigned to the competition and fitting):
 * created on first use; switching template drops the old template's synced
 * scores, which the next sync writes again on the new one.
 */
export async function prepareSyncTask(ecId: string, templateId: string, label: string) {
  const existing = await findSyncTask(ecId, label);
  if (existing?.judgingTemplateId === templateId) return { task: existing, created: false, cleared: 0 };
  if (existing) {
    const [del] = await db.$transaction([
      db.judgingScore.deleteMany({ where: { judgingTaskId: existing.id } }),
      db.judgingTask.update({ where: { id: existing.id }, data: { judgingTemplateId: templateId } }),
    ]);
    return { task: await findSyncTask(ecId, label), created: false, cleared: del.count };
  }
  let routeSlug = randomBytes(10).toString("hex");
  while (await db.judgingTask.findUnique({ where: { routeSlug } })) routeSlug = randomBytes(10).toString("hex");
  await db.judgingTask.create({
    data: {
      eventCompetitionId: ecId, judgingTemplateId: templateId, routeSlug, label,
      passcode: Array.from({ length: 6 }, () => PASSCODE_CHARS[randomInt(PASSCODE_CHARS.length)]).join(""),
    },
  });
  return { task: await findSyncTask(ecId, label), created: true, cleared: 0 };
}

/** The sync task with its template's criteria, mapped onto the items — or a 409. */
export async function loadSyncTask(taskId: string, items: ScoreItem[], labels: SourceLabels) {
  const task = await db.judgingTask.findUniqueOrThrow({
    where: { id: taskId },
    select: { id: true, completedAt: true, judgingTemplate: { select: { id: true, name: true, code: true, criterions: { select: CRITERIA_SELECT } } } },
  });
  const mapping = scoreTemplateMapping(task.judgingTemplate.criterions, items, labels);
  if (!mapping.ok) throw Object.assign(new Error(`Templat tidak sesuai: ${mapping.reason}`), { status: 409 });
  return { task, mapping };
}

export type SyncTask = Awaited<ReturnType<typeof loadSyncTask>>["task"];
export type SyncMapping = Extract<Awaited<ReturnType<typeof loadSyncTask>>["mapping"], { ok: true }>;

/** One item's counted result for a team. */
export type ItemResult = { score: number; seconds: number | null };

/**
 * A team's value for each criterion from its counted results per item: the
 * item's score, the total score, or the total time (only when every counted
 * run has a time). Null map entries are never produced; absent = no value.
 */
export function criterionValues(mapping: SyncMapping, perItem: Map<string, ItemResult>) {
  type Val = { score: number | null; timeSeconds: number | null };
  const vals = new Map<string, Val>();
  const runs = [...perItem.values()];
  for (const c of mapping.criteria) {
    if (!c.id) continue;
    if (c.source.kind === "case") {
      const p = perItem.get(c.source.caseId);
      if (p) vals.set(c.id, { score: p.score, timeSeconds: null });
    } else if (c.source.kind === "total") {
      vals.set(c.id, { score: runs.reduce((s, p) => s + p.score, 0), timeSeconds: null });
    } else if (runs.every(p => p.seconds != null)) {
      vals.set(c.id, { score: null, timeSeconds: runs.reduce((s, p) => s + p.seconds!, 0) });
    }
  }
  return vals;
}

type Val = { score: number | null; timeSeconds: number | null };
type LockTeam = {
  id: string;
  contingent: Parameters<typeof contingentStateId>[0];
};

/**
 * Write `desired` (teamId → criterionId → value) into the task's scores:
 * create, update, leave unchanged, or delete (a score whose team or criterion
 * has no desired value). Teams that are locked are skipped entirely.
 */
export async function writeSyncScores(opts: {
  ec: Pick<SyncEc, "id" | "judgingStatus">;
  task: { id: string; completedAt: Date | null };
  mapping: SyncMapping;
  teams: LockTeam[];
  desired: Map<string, Map<string, Val>>;
}) {
  const { ec, task, mapping, teams, desired } = opts;
  const locks = await taskLockMap("event", task, ec.id, ec.judgingStatus);
  const lockedTeams = new Map<string, string | null>();
  for (const t of teams) {
    const l = teamLocked(locks, contingentStateId(t.contingent));
    if (l.locked) lockedTeams.set(t.id, l.message);
  }

  const existing = await db.judgingScore.findMany({
    where: { judgingTaskId: task.id },
    select: { id: true, teamId: true, criterionId: true, score: true, timeSeconds: true },
  });
  const criterionIds = new Set(mapping.criteria.map(c => c.id));
  const creates: { judgingTaskId: string; teamId: string; criterionId: string; score: number | null; timeSeconds: number | null }[] = [];
  const updates: { id: string; v: Val }[] = [];
  const deletes: string[] = [];
  let unchanged = 0;
  const seen = new Set<string>();
  for (const s of existing) {
    if (lockedTeams.has(s.teamId)) continue;
    seen.add(`${s.teamId}|${s.criterionId}`);
    const want = criterionIds.has(s.criterionId) ? desired.get(s.teamId)?.get(s.criterionId) : undefined;
    if (!want) deletes.push(s.id);
    else if (want.score === s.score && want.timeSeconds === s.timeSeconds) unchanged++;
    else updates.push({ id: s.id, v: want });
  }
  for (const [teamId, vals] of desired) {
    if (lockedTeams.has(teamId)) continue;
    for (const [criterionId, v] of vals)
      if (!seen.has(`${teamId}|${criterionId}`)) creates.push({ judgingTaskId: task.id, teamId, criterionId, ...v });
  }

  const ops = [
    ...(deletes.length ? [db.judgingScore.deleteMany({ where: { id: { in: deletes } } })] : []),
    ...(creates.length ? [db.judgingScore.createMany({ data: creates, skipDuplicates: true })] : []),
    ...updates.map(u => db.judgingScore.update({ where: { id: u.id }, data: u.v })),
  ];
  for (let i = 0; i < ops.length; i += 500) await db.$transaction(ops.slice(i, i + 500));
  // Mark the task touched, so "last synced" shows even when nothing changed.
  await db.judgingTask.update({ where: { id: task.id }, data: { updatedAt: new Date() } });

  const scoredBefore = new Set(existing.map(s => s.teamId));
  return {
    created: creates.length, updated: updates.length, unchanged, cleared: deletes.length,
    lockedTeams,
    /** Locked teams the sync would have touched (a result now, or a score before). */
    lockedTouched: (id: string) => lockedTeams.has(id) && (desired.has(id) || scoredBefore.has(id)),
  };
}

/** What every platform's sync reports back (CSI cases and arena challenges alike). */
export type OnlineSyncSummary = {
  template: { id: string; name: string; code: string };
  taskId: string;
  /** Per configured case / challenge. */
  items: { id: string; title: string; registered: number; scored: number }[];
  teamsInCompetition: number;
  teamsRegistered: number;
  teamsScored: number;
  created: number; updated: number; unchanged: number; cleared: number;
  /** Registered teams with no counted result yet. */
  noResult: { teamId: string; teamName: string; contingentName: string }[];
  /** Teams whose state (or the task, for their state) is locked — left as they were. */
  locked: { teamId: string; teamName: string; contingentName: string; message: string | null }[];
  /** Platform players on these items that are not a team of this event-competition. */
  unmatched: { userId: string; alias: string | null; cases: string[]; reason: "other" | "unknown" }[];
  syncedAt: string;
};

/** Why the competition can't sync now, beyond the platform's own checks, or null. */
export function judgingSyncBlocked(ec: Pick<SyncEc, "judgingMethod" | "judgingStatus">): { error: string; message: string; status: number } | null {
  if (ec.judgingMethod !== "SCORE") return { error: "NOT_SCORE_METHOD", message: "Kaedah penghakiman pertandingan ini bukan Skor (templat).", status: 409 };
  if (judgingLocked(ec.judgingStatus)) return { error: "JUDGING_LOCKED", message: "Penghakiman telah diumumkan selesai dan dikunci; buka semula untuk menyelaraskan.", status: 423 };
  return null;
}
