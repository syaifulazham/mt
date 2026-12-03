import { csiConfigured, csiErrorMessage } from "@/lib/eptim-csi";
import { SYNC_LABEL as CSI_SYNC_LABEL, loadCsiCompetition, syncBlocked as csiSyncBlocked, syncCsiResults, type CsiCompetitionCtx } from "@/lib/csi-score-sync";
import { CSI_LABELS, csiDefaultDraft } from "@/lib/csi-score-template";
import {
  ARENAS, arenaSyncBlocked, loadArenaCompetition, syncArenaResults, type ArenaCompetitionCtx, type ArenaKind,
} from "@/lib/arena-score-sync";
import { defaultDraft, templateCode } from "@/lib/online-score-template";
import type { OnlineSource } from "@/lib/online-results-route";

// The platforms behind the shared judging panel routes (src/lib/online-results-route.ts).

export const csiSource: OnlineSource<CsiCompetitionCtx> = {
  tag: "[eptim-csi]",
  name: "Eptim CSI",
  labels: CSI_LABELS,
  syncLabel: CSI_SYNC_LABEL,
  configured: csiConfigured,
  load: loadCsiCompetition,
  ec: ctx => ctx.ec,
  items: ctx => ctx.cases,
  blocked: csiSyncBlocked,
  sync: syncCsiResults,
  errorMessage: csiErrorMessage,
  status: ctx => ({ cases: ctx.cases, timeLimitMinutes: ctx.timeLimitMinutes }),
  defaultDraft: ctx => csiDefaultDraft({
    competitionCode: ctx.ec.competition.code, competitionName: ctx.ec.competition.name,
    csiName: ctx.ec.eptimCsiCompetitionName, cases: ctx.cases,
  }),
  ai: ctx => ({
    feature: "csi-results-suggest",
    domain: "Eptim CSI competition (crime-scene investigation cases; each team plays each case and gets a score out of the case's max score, plus how long the run took)",
    itemWord: "case",
    info: {
      competition: { code: ctx.ec.competition.code, name: ctx.ec.competition.name },
      csiCompetition: ctx.ec.eptimCsiCompetitionName,
      timeLimitMinutes: ctx.timeLimitMinutes,
      cases: ctx.cases.map(c => ({ title: c.title, slug: c.slug, maxScore: c.maxScore, difficulty: c.difficulty, summary: c.summary?.slice(0, 400) ?? null })),
    },
    codePrefix: "CSI",
    timeHint: `Runs often go past the competition's time limit, so set maxTime to at least ${4 * 3600 * ctx.cases.length}.`,
  }),
};

const ARENA_DOMAIN: Record<ArenaKind, string> = {
  fc1: "Eptim FC-1 competition (AI simulation challenges on the Viblock Arena; each player's best completed run on a challenge gives a score out of the challenge's max score, plus the run's elapsed time in seconds)",
  drone: "Eptim Drone competition (drone simulation challenges; each team's or player's best completed scored run on a challenge gives a score out of the challenge's max score, plus the run's elapsed time in seconds)",
};

function arenaSource(kind: ArenaKind): OnlineSource<ArenaCompetitionCtx> {
  const arena = ARENAS[kind];
  return {
    tag: arena.logTag,
    name: arena.name,
    labels: arena.labels,
    syncLabel: arena.syncLabel,
    configured: () => arena.client.configured(),
    load: (eventId, ecId) => loadArenaCompetition(kind, eventId, ecId),
    ec: ctx => ctx.ec,
    items: ctx => ctx.items,
    blocked: arenaSyncBlocked,
    sync: syncArenaResults,
    errorMessage: e => arena.client.errorMessage(e as { status?: number; message?: string }),
    defaultDraft: ctx => defaultDraft({
      name: `${arena.name} — ${ctx.ec.competition.code} ${ctx.ec.competition.name}`,
      code: templateCode(arena.codePrefix, ctx.ec.competition.code),
      description: `Keputusan ${arena.name}: skor larian terbaik yang selesai bagi ${ctx.items.length > 1 ? "setiap cabaran" : "cabaran"} dan jumlah masa. Kedudukan: jumlah skor tertinggi, kemudian masa terpendek.`,
      items: ctx.items,
      maxTimePerItem: 3600,
    }),
    ai: ctx => ({
      feature: kind === "fc1" ? "fc1-results-suggest" : "drone-results-suggest",
      domain: ARENA_DOMAIN[kind],
      itemWord: "challenge",
      info: {
        competition: { code: ctx.ec.competition.code, name: ctx.ec.competition.name },
        challenges: ctx.items.map(c => ({ title: c.title, maxScore: c.maxScore })),
      },
      codePrefix: arena.codePrefix,
      timeHint: `Set maxTime to at least ${3600 * ctx.items.length}.`,
    }),
  };
}

export const fc1Source = arenaSource("fc1");
export const droneSource = arenaSource("drone");
