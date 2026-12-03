import { db } from "@/lib/db";
import {
  csiListCaseResults, csiListCompetitionCases, csiListCompetitionRegistrations, toCsiUserId, type CsiResult,
} from "@/lib/eptim-csi";
import { CSI_LABELS, type CsiCaseInfo } from "@/lib/csi-score-template";
import {
  WRITE_ROLES, criterionValues, effectiveTemplateId as sharedEffectiveTemplateId, findSyncTask as sharedFindSyncTask,
  judgingSyncBlocked, loadSyncTask, prepareSyncTask as sharedPrepareSyncTask, templatesWithFit as sharedTemplatesWithFit,
  writeSyncScores, type ItemResult, type OnlineSyncSummary,
} from "@/lib/online-score-sync";

/**
 * Copying an event-competition's Eptim CSI results into judging scores, so they
 * appear in Penghakiman, the Scoreboard and the public results board like a
 * judge's.
 *
 * Scores are written through the competition's own judging task labelled
 * SYNC_LABEL, on the template the organizer chose (created on first use). Each
 * run rewrites that task's scores from CSI — upserted on (task, team,
 * criterion), so re-running never duplicates — and clears a team's score once
 * CSI no longer has a finished run for it (e.g. after "Set semula").
 *
 * A team's score on a case is its official (ranked) run when that run is
 * completed, else its latest completed run; only cases the team registered on
 * through the CSI competition count.
 */

export const SYNC_LABEL = "Selaraskan Eptim CSI";
export { WRITE_ROLES };

/** The event-competition and its configured cases, with max scores from CSI where it answers. */
export async function loadCsiCompetition(eventId: string, ecId: string) {
  const ec = await db.eventCompetition.findFirst({
    where: { id: ecId, eventId },
    select: {
      id: true, eventId: true, competitionId: true, judgingStatus: true, judgingMethod: true, configLockedAt: true,
      eptimCsiCompetitionId: true, eptimCsiCompetitionName: true, eptimCsiCases: true,
      competition: { select: { code: true, name: true } },
      judgingTemplates: { select: { judgingTemplateId: true }, orderBy: { createdAt: "asc" } },
    },
  });
  if (!ec) return null;
  const picked = (ec.eptimCsiCases as { id: string; slug: string; title: string }[] | null) ?? [];
  let timeLimitMinutes: number | null = null;
  const details = new Map<string, { maxScore: number | null; summary: string | null; difficulty: number | null }>();
  if (ec.eptimCsiCompetitionId && picked.length) {
    try {
      const r = await csiListCompetitionCases(ec.eptimCsiCompetitionId);
      timeLimitMinutes = r.competition.time_limit_minutes;
      for (const c of r.cases) details.set(c.id, { maxScore: c.max_score, summary: c.summary, difficulty: c.difficulty });
    } catch (e) {
      console.error("[eptim-csi] competition cases lookup failed:", e);
    }
  }
  const cases = picked.map(c => ({
    id: c.id, slug: c.slug, title: c.title,
    maxScore: details.get(c.id)?.maxScore ?? null,
    summary: details.get(c.id)?.summary ?? null,
    difficulty: details.get(c.id)?.difficulty ?? null,
    inCompetition: details.size === 0 || details.has(c.id),
  }));
  return { ec, cases, timeLimitMinutes };
}

export type CsiCompetitionCtx = NonNullable<Awaited<ReturnType<typeof loadCsiCompetition>>>;

/** Every template with why it can't hold the CSI results (null = it can). */
export const templatesWithFit = (cases: CsiCaseInfo[]) => sharedTemplatesWithFit(cases, CSI_LABELS);

/** The competition's sync task, if any. */
export const findSyncTask = (ecId: string) => sharedFindSyncTask(ecId, SYNC_LABEL);

/**
 * The template the sync writes with: the sync task's, while it is still
 * assigned and fits; else the first assigned template that fits.
 */
export const effectiveTemplateId = (
  ctx: CsiCompetitionCtx, fits: { id: string; fit: string | null }[], syncTemplateId: string | null,
) => sharedEffectiveTemplateId(ctx.ec, fits, syncTemplateId);

/** Make the sync task use `templateId` (see src/lib/online-score-sync.ts). */
export const prepareSyncTask = (ctx: CsiCompetitionCtx, templateId: string) =>
  sharedPrepareSyncTask(ctx.ec.id, templateId, SYNC_LABEL);

type Pick_ = ItemResult;

/** The run whose score counts: the ranked run when completed, else the latest completed. */
function countedRun(runs: CsiResult[]): Pick_ | null {
  const done = runs.filter(r => r.status === "completed" && r.score != null);
  const run = done.find(r => r.ranked) ?? done[0]; // runs come newest first
  if (!run) return null;
  const seconds = run.duration_seconds
    ?? (run.completed_at ? Math.round((new Date(run.completed_at).getTime() - new Date(run.started_at).getTime()) / 1000) : null);
  return { score: run.score!, seconds };
}

export type CsiSyncSummary = OnlineSyncSummary;

/** Sync every result of the competition's configured cases into the sync task. */
export async function syncCsiResults(ctx: CsiCompetitionCtx, taskId: string): Promise<CsiSyncSummary> {
  const { ec, cases } = ctx;
  const { task, mapping } = await loadSyncTask(taskId, cases, CSI_LABELS);

  const teams = await db.team.findMany({
    where: { competitionId: ec.competitionId, teamEvents: { some: { eventId: ec.eventId } } },
    select: {
      id: true, name: true, csiAccess: { select: { csiUserId: true } },
      contingent: {
        select: {
          name: true, stateId: true,
          school: { select: { stateId: true } }, higherInstitution: { select: { stateId: true } },
          country: { select: { codeIso2: true } },
        },
      },
    },
  });
  // A team's CSI player is its stored account, else the id registration derives.
  const byUser = new Map(teams.map(t => [t.csiAccess?.csiUserId ?? toCsiUserId(t.id), t]));

  // Fail the whole sync on any CSI error, so a missing page never clears scores.
  const [regs, ...resultsByCase] = await Promise.all([
    csiListCompetitionRegistrations(ec.eptimCsiCompetitionId!),
    ...cases.map(c => csiListCaseResults(c.slug)),
  ]);
  const caseIds = new Set(cases.map(c => c.id));
  const registered = new Map<string, Set<string>>(); // userId → caseIds
  const strangers = new Map<string, { alias: string | null; cases: Set<string> }>();
  for (const r of regs) {
    if (!caseIds.has(r.case.id)) continue;
    if (byUser.has(r.user_id)) {
      registered.set(r.user_id, (registered.get(r.user_id) ?? new Set()).add(r.case.id));
    } else {
      const s = strangers.get(r.user_id) ?? { alias: r.alias, cases: new Set<string>() };
      s.cases.add(r.case.title);
      strangers.set(r.user_id, s);
    }
  }

  // userId → caseId → counted run
  const counted = new Map<string, Map<string, Pick_>>();
  cases.forEach((c, i) => {
    const runsBy = new Map<string, CsiResult[]>();
    for (const run of resultsByCase[i]) runsBy.set(run.user_id, [...(runsBy.get(run.user_id) ?? []), run]);
    for (const [userId, runs] of runsBy) {
      if (!registered.get(userId)?.has(c.id)) continue;
      const p = countedRun(runs);
      if (p) counted.set(userId, (counted.get(userId) ?? new Map()).set(c.id, p));
    }
  });

  // Desired score per (team, criterion); absent = clear.
  const desired = new Map<string, ReturnType<typeof criterionValues>>(); // teamId → criterionId → value
  for (const [userId, perCase] of counted) desired.set(byUser.get(userId)!.id, criterionValues(mapping, perCase));

  const w = await writeSyncScores({ ec, task, mapping, teams, desired });

  // Players that are another event/competition's team vs unknown to MT.
  const strangerIds = [...strangers.keys()];
  const known = new Set<string>();
  if (strangerIds.length) {
    const [byAccess, byId] = await Promise.all([
      db.teamCsiAccess.findMany({ where: { csiUserId: { in: strangerIds } }, select: { csiUserId: true } }),
      db.team.findMany({ where: { id: { in: strangerIds } }, select: { id: true } }),
    ]);
    byAccess.forEach(a => known.add(a.csiUserId));
    byId.forEach(t => known.add(toCsiUserId(t.id)));
  }

  const regTeams = [...registered.keys()].map(u => byUser.get(u)!);
  const lite = (t: (typeof teams)[number]) => ({ teamId: t.id, teamName: t.name, contingentName: t.contingent.name });
  return {
    template: { id: task.judgingTemplate.id, name: task.judgingTemplate.name, code: task.judgingTemplate.code },
    taskId: task.id,
    items: cases.map(c => ({
      id: c.id, title: c.title,
      registered: [...registered.values()].filter(s => s.has(c.id)).length,
      scored: [...counted.values()].filter(m => m.has(c.id)).length,
    })),
    teamsInCompetition: teams.length,
    teamsRegistered: regTeams.length,
    teamsScored: [...desired.keys()].filter(id => !w.lockedTeams.has(id)).length,
    created: w.created, updated: w.updated, unchanged: w.unchanged, cleared: w.cleared,
    noResult: regTeams.filter(t => !desired.has(t.id)).map(lite).sort((a, b) => a.teamName.localeCompare(b.teamName)),
    locked: teams.filter(t => w.lockedTouched(t.id)).map(t => ({ ...lite(t), message: w.lockedTeams.get(t.id) ?? null })),
    unmatched: strangerIds
      .map(u => ({ userId: u, alias: strangers.get(u)!.alias, cases: [...strangers.get(u)!.cases], reason: known.has(u) ? "other" as const : "unknown" as const }))
      .sort((a, b) => a.reason.localeCompare(b.reason) || (a.alias ?? a.userId).localeCompare(b.alias ?? b.userId)),
    syncedAt: new Date().toISOString(),
  };
}

/** Why the competition can't sync now, or null. */
export function syncBlocked(ctx: CsiCompetitionCtx): { error: string; message: string; status: number } | null {
  if (!ctx.ec.eptimCsiCompetitionId) return { error: "NOT_CSI", message: "Pertandingan ini tidak dipautkan ke Eptim CSI.", status: 400 };
  if (ctx.cases.length === 0) return { error: "NO_CASES", message: "Tiada kes CSI dipilih untuk pertandingan ini.", status: 409 };
  return judgingSyncBlocked(ctx.ec);
}
