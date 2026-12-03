import { db } from "@/lib/db";
import type { ArenaChallengeScore, ArenaClient } from "@/lib/arena-client";
import { fc1 } from "@/lib/eptim-fc1";
import { droneArena } from "@/lib/eptim-drone";
import type { ScoreItem, SourceLabels } from "@/lib/online-score-template";
import {
  criterionValues, judgingSyncBlocked, loadSyncTask, writeSyncScores,
  type ItemResult, type OnlineSyncSummary,
} from "@/lib/online-score-sync";

/**
 * Eptim FC-1 and Eptim Drone ("arena" partners, src/lib/arena-client.ts) for
 * the organizer: the registered teams of each linked competition with their
 * progress per challenge ("Pantauan Pertandingan Dalam Talian"), and copying
 * their results into judging scores the way Eptim CSI does
 * (src/lib/online-score-sync.ts).
 *
 * Results come from GET /scores?challenge_id= — one paged call per configured
 * challenge, never per player. A player's result on a challenge is the
 * partner's best completed run (highest score, then fastest). Players are
 * matched to MT by the partner's own id (FC-1 uuid) where MT stores it, else
 * by userid; FC-1's per-player lookups by userid have failed for existing
 * players, so they are not used.
 *
 * Who plays:
 *   - FC-1: each participant's own player (ParticipantFc1Access); registrations
 *     in participant_fc1_challenges.
 *   - Drone: the team account (TeamDroneAccess, team competitions;
 *     team_drone_challenges) or the participant's own player (DroneAccess,
 *     individual competitions; participant_drone_challenges).
 * A team with several players takes, per challenge, its best player's result.
 *
 * Only the registration anchor (parentId null) is read, as AGENTS.md requires.
 */

export type ArenaKind = "fc1" | "drone";

type ArenaDef = {
  kind: ArenaKind;
  name: string;           // "Eptim FC-1"
  labels: SourceLabels;
  syncLabel: string;      // the judging task the scores go through
  codePrefix: string;     // template code prefix
  client: ArenaClient;
  logTag: string;
};

export const ARENAS: Record<ArenaKind, ArenaDef> = {
  fc1: {
    kind: "fc1", name: "Eptim FC-1", labels: { short: "FC-1", item: "cabaran" },
    syncLabel: "Selaraskan Eptim FC-1", codePrefix: "FC1", client: fc1, logTag: "[eptim-fc1]",
  },
  drone: {
    kind: "drone", name: "Eptim Drone", labels: { short: "Drone", item: "cabaran" },
    syncLabel: "Selaraskan Eptim Drone", codePrefix: "DRONE", client: droneArena, logTag: "[eptim-drone]",
  },
};

export const isArenaKind = (k: string): k is ArenaKind => k === "fc1" || k === "drone";

type ChallengeRef = { id: string; name: string; challenge_mode?: string; status?: string };

const EC_SELECT = {
  id: true, eventId: true, competitionId: true, judgingStatus: true, judgingMethod: true, configLockedAt: true,
  fc1EventId: true, fc1Challenges: true, droneEventId: true, droneChallenges: true,
  competition: { select: { code: true, name: true } },
  judgingTemplates: { select: { judgingTemplateId: true }, orderBy: { createdAt: "asc" as const } },
} as const;

/** Where an arena's picks live on the event-competition. */
function linkOf(kind: ArenaKind, ec: { fc1EventId: string | null; fc1Challenges: unknown; droneEventId: string | null; droneChallenges: unknown }) {
  const raw = (kind === "fc1" ? ec.fc1Challenges : ec.droneChallenges) as ChallengeRef[] | null;
  return { partnerEventId: kind === "fc1" ? ec.fc1EventId : ec.droneEventId, challenges: Array.isArray(raw) ? raw : [] };
}

const linkedWhere = (kind: ArenaKind) =>
  kind === "fc1" ? { fc1EventId: { not: null } } : { droneEventId: { not: null } };

/**
 * The event-competition (registration anchor) and its configured challenges as
 * scored items. Max scores are read from the partner's top result where one
 * exists (its challenge list carries none).
 */
export async function loadArenaCompetition(kind: ArenaKind, eventId: string, ecId: string) {
  const ec = await db.eventCompetition.findFirst({ where: { id: ecId, eventId, parentId: null }, select: EC_SELECT });
  if (!ec) return null;
  const arena = ARENAS[kind];
  const { partnerEventId, challenges } = linkOf(kind, ec);
  const maxScores = arena.client.configured()
    ? await Promise.all(challenges.map(c =>
        arena.client.challengeScores(c.id, { limit: 1 }).then(r => r[0]?.maxScore ?? null).catch(() => null)))
    : challenges.map(() => null);
  const items: ScoreItem[] = challenges.map((c, i) => ({ id: c.id, slug: c.name, title: c.name, maxScore: maxScores[i] }));
  return { kind, arena, ec, partnerEventId, items };
}

export type ArenaCompetitionCtx = NonNullable<Awaited<ReturnType<typeof loadArenaCompetition>>>;

// ─── Roster: the competition's teams and their partner players ──────────────

type Player = {
  teamId: string;
  participantId: string | null;
  userid: string;
  uuid: string | null;
  /** Participant name, or null for the team account. */
  name: string | null;
};

const TEAM_SELECT = {
  id: true, name: true,
  droneAccess: { select: { droneUserId: true } },
  members: { select: { participantId: true, participant: { select: { name: true } } } },
  contingent: {
    select: {
      name: true, stateId: true,
      state: { select: { name: true } },
      school: { select: { stateId: true, state: { select: { name: true } } } },
      higherInstitution: { select: { stateId: true, state: { select: { name: true } } } },
      country: { select: { codeIso2: true } },
    },
  },
} as const;

async function arenaRoster(kind: ArenaKind, ec: { id: string; eventId: string; competitionId: string }) {
  const teams = await db.team.findMany({
    where: { competitionId: ec.competitionId, teamEvents: { some: { eventId: ec.eventId } } },
    select: TEAM_SELECT,
  });
  const teamOfParticipant = new Map<string, string>();
  const nameOf = new Map<string, string>();
  for (const t of teams) for (const m of t.members) {
    if (!teamOfParticipant.has(m.participantId)) teamOfParticipant.set(m.participantId, t.id);
    nameOf.set(m.participantId, m.participant.name);
  }
  const participantIds = [...teamOfParticipant.keys()];

  const players: Player[] = [];
  /** teamId → challengeId → first registration time */
  const registeredAt = new Map<string, Map<string, Date>>();
  const addReg = (teamId: string | undefined, challengeId: string, at: Date) => {
    if (!teamId) return;
    const m = registeredAt.get(teamId) ?? new Map<string, Date>();
    const prev = m.get(challengeId);
    if (!prev || at < prev) m.set(challengeId, at);
    registeredAt.set(teamId, m);
  };

  if (kind === "fc1") {
    const [access, regs] = await Promise.all([
      db.participantFc1Access.findMany({ where: { participantId: { in: participantIds } }, select: { participantId: true, fc1UserId: true, fc1Uuid: true } }),
      db.participantFc1Challenge.findMany({ where: { eventCompetitionId: ec.id }, select: { participantId: true, challengeId: true, createdAt: true } }),
    ]);
    for (const a of access)
      players.push({ teamId: teamOfParticipant.get(a.participantId)!, participantId: a.participantId, userid: a.fc1UserId, uuid: a.fc1Uuid, name: nameOf.get(a.participantId) ?? null });
    for (const r of regs) addReg(teamOfParticipant.get(r.participantId), r.challengeId, r.createdAt);
  } else {
    const [access, teamRegs, partRegs] = await Promise.all([
      db.droneAccess.findMany({ where: { participantId: { in: participantIds } }, select: { participantId: true, droneUserId: true } }),
      db.teamDroneChallenge.findMany({ where: { eventCompetitionId: ec.id }, select: { teamId: true, challengeId: true, createdAt: true } }),
      db.participantDroneChallenge.findMany({ where: { eventCompetitionId: ec.id }, select: { participantId: true, challengeId: true, createdAt: true } }),
    ]);
    for (const t of teams)
      if (t.droneAccess) players.push({ teamId: t.id, participantId: null, userid: t.droneAccess.droneUserId, uuid: null, name: null });
    for (const a of access)
      players.push({ teamId: teamOfParticipant.get(a.participantId)!, participantId: a.participantId, userid: a.droneUserId, uuid: null, name: nameOf.get(a.participantId) ?? null });
    const teamIds = new Set(teams.map(t => t.id));
    for (const r of teamRegs) addReg(teamIds.has(r.teamId) ? r.teamId : undefined, r.challengeId, r.createdAt);
    for (const r of partRegs) addReg(teamOfParticipant.get(r.participantId), r.challengeId, r.createdAt);
  }

  const byUuid = new Map<string, Player>();
  const byUserid = new Map<string, Player>();
  for (const p of players) {
    if (p.uuid && !byUuid.has(p.uuid)) byUuid.set(p.uuid, p);
    const k = p.userid.toLowerCase();
    if (!byUserid.has(k)) byUserid.set(k, p);
  }
  const match = (s: ArenaChallengeScore) => byUuid.get(s.userUuid) ?? (s.userid ? byUserid.get(s.userid.toLowerCase()) : undefined);

  return { teams, players, registeredAt, match };
}

/** Partner players MT knows (another competition's or event's) among these, by uuid / userid. */
async function knownElsewhere(kind: ArenaKind, rows: ArenaChallengeScore[]) {
  const uuids = rows.map(r => r.userUuid);
  const userids = rows.map(r => r.userid).filter((u): u is string => !!u);
  const known = new Set<string>();
  if (!rows.length) return known;
  if (kind === "fc1") {
    const hits = await db.participantFc1Access.findMany({
      where: { OR: [{ fc1Uuid: { in: uuids } }, { fc1UserId: { in: userids } }] }, select: { fc1Uuid: true, fc1UserId: true },
    });
    for (const h of hits) { if (h.fc1Uuid) known.add(h.fc1Uuid); known.add(h.fc1UserId.toLowerCase()); }
  } else {
    const [a, b] = await Promise.all([
      db.droneAccess.findMany({ where: { droneUserId: { in: userids } }, select: { droneUserId: true } }),
      db.teamDroneAccess.findMany({ where: { droneUserId: { in: userids } }, select: { droneUserId: true } }),
    ]);
    for (const h of [...a, ...b]) known.add(h.droneUserId.toLowerCase());
  }
  return known;
}

/** Better of two results on one challenge: higher score, then the shorter run. */
const better = (a: ItemResult, b: ItemResult) =>
  b.score !== a.score ? (b.score > a.score ? b : a)
    : (b.seconds ?? Infinity) < (a.seconds ?? Infinity) ? b : a;

/** Elapsed seconds kept to the hundredth (the partners report sub-millisecond floats). */
const secs = (s: number | null) => (s == null ? null : Math.round(s * 100) / 100);

// ─── Sync into judging ──────────────────────────────────────────────────────

/** Sync every result of the competition's configured challenges into the sync task. */
export async function syncArenaResults(ctx: ArenaCompetitionCtx, taskId: string): Promise<OnlineSyncSummary> {
  const { kind, arena, ec, items } = ctx;
  const { task, mapping } = await loadSyncTask(taskId, items, arena.labels);
  const roster = await arenaRoster(kind, ec);

  // Fail the whole sync on any partner error, so a missing page never clears scores.
  const scoresByItem = await Promise.all(items.map(c => arena.client.challengeScores(c.id)));

  const counted = new Map<string, Map<string, ItemResult>>(); // teamId → challengeId → result
  const strangers = new Map<string, { row: ArenaChallengeScore; items: Set<string> }>();
  items.forEach((c, i) => {
    for (const row of scoresByItem[i]) {
      const p = roster.match(row);
      if (!p) {
        const s = strangers.get(row.userUuid) ?? { row, items: new Set<string>() };
        s.items.add(c.title);
        strangers.set(row.userUuid, s);
        continue;
      }
      if (row.bestScore == null) continue;
      const res: ItemResult = { score: row.bestScore, seconds: secs(row.elapsedSeconds) };
      const per = counted.get(p.teamId) ?? new Map<string, ItemResult>();
      const prev = per.get(c.id);
      per.set(c.id, prev ? better(prev, res) : res);
      counted.set(p.teamId, per);
    }
  });

  const desired = new Map<string, ReturnType<typeof criterionValues>>();
  for (const [teamId, per] of counted) desired.set(teamId, criterionValues(mapping, per));
  const w = await writeSyncScores({ ec, task, mapping, teams: roster.teams, desired });

  const known = await knownElsewhere(kind, [...strangers.values()].map(s => s.row));
  const isKnown = (r: ArenaChallengeScore) => known.has(r.userUuid) || (!!r.userid && known.has(r.userid.toLowerCase()));
  const lite = (t: (typeof roster.teams)[number]) => ({ teamId: t.id, teamName: t.name, contingentName: t.contingent.name });
  const regTeams = roster.teams.filter(t => roster.registeredAt.has(t.id));

  return {
    template: { id: task.judgingTemplate.id, name: task.judgingTemplate.name, code: task.judgingTemplate.code },
    taskId: task.id,
    items: items.map(c => ({
      id: c.id, title: c.title,
      registered: [...roster.registeredAt.values()].filter(m => m.has(c.id)).length,
      scored: [...counted.values()].filter(m => m.has(c.id)).length,
    })),
    teamsInCompetition: roster.teams.length,
    teamsRegistered: regTeams.length,
    teamsScored: [...desired.keys()].filter(id => !w.lockedTeams.has(id)).length,
    created: w.created, updated: w.updated, unchanged: w.unchanged, cleared: w.cleared,
    noResult: regTeams.filter(t => !desired.has(t.id)).map(lite).sort((a, b) => a.teamName.localeCompare(b.teamName)),
    locked: roster.teams.filter(t => w.lockedTouched(t.id)).map(t => ({ ...lite(t), message: w.lockedTeams.get(t.id) ?? null })),
    unmatched: [...strangers.values()]
      .map(s => ({ userId: s.row.userUuid, alias: s.row.fullName, cases: [...s.items], reason: isKnown(s.row) ? "other" as const : "unknown" as const }))
      .sort((a, b) => a.reason.localeCompare(b.reason) || (a.alias ?? a.userId).localeCompare(b.alias ?? b.userId)),
    syncedAt: new Date().toISOString(),
  };
}

/** Why the competition can't sync now, or null. */
export function arenaSyncBlocked(ctx: ArenaCompetitionCtx): { error: string; message: string; status: number } | null {
  if (!ctx.partnerEventId) return { error: "NOT_LINKED", message: `Pertandingan ini tidak dipautkan ke ${ctx.arena.name}.`, status: 400 };
  if (ctx.items.length === 0) return { error: "NO_CHALLENGES", message: `Tiada cabaran ${ctx.arena.labels.short} dipilih untuk pertandingan ini.`, status: 409 };
  return judgingSyncBlocked(ctx.ec);
}

// ─── Monitoring (Pantauan Pertandingan Dalam Talian) ────────────────────────

export type ArenaProgress = {
  status: "completed" | "attempted" | "none";
  score: number | null;
  maxScore: number | null;
  elapsedSeconds: number | null;
  completedAt: string | null;
  attempts: number;
  lastOutcome: string | null;
};

export type ArenaMonitorTeam = {
  teamId: string;
  teamName: string;
  contingentName: string;
  stateName: string | null;
  /** Partner players of the team: participant names, or "Akaun pasukan". */
  players: string[];
  hasAccount: boolean;
  /** challengeId → registration time */
  registeredAt: Record<string, string>;
  /** challengeId → progress (absent = not started) */
  progress: Record<string, ArenaProgress>;
};

export type ArenaMonitorCompetition = {
  ecId: string;
  code: string;
  name: string;
  partnerEventId: string | null;
  challenges: (ChallengeRef & { registered: number; played: number })[];
  /** Teams registered on, or with a result on, at least one configured challenge. */
  teams: ArenaMonitorTeam[];
  teamsInEvent: number;
  teamsWithAccount: number;
  /** Players on these challenges that match no team of this competition. */
  unmatched: number;
  error: string | null;
};

const progressOf = (row: ArenaChallengeScore): ArenaProgress => ({
  status: row.bestScore != null ? "completed" : row.attemptCount > 0 ? "attempted" : "none",
  score: row.bestScore, maxScore: row.maxScore, elapsedSeconds: secs(row.elapsedSeconds),
  completedAt: row.completedAt, attempts: row.attemptCount, lastOutcome: row.lastOutcome,
});

export async function arenaMonitor(kind: ArenaKind, eventId: string): Promise<{ competitions: ArenaMonitorCompetition[]; keyEventId: string | null; keyError: string | null }> {
  const arena = ARENAS[kind];
  const ecs = await db.eventCompetition.findMany({
    where: { eventId, parentId: null, ...linkedWhere(kind) },
    select: EC_SELECT,
    orderBy: { competition: { code: "asc" } },
  });
  // The partner event the API key belongs to: picks from another event can't be read with it.
  let keyEventId: string | null = null, keyError: string | null = null;
  try { keyEventId = (await arena.client.listChallenges()).eventId; }
  catch (e) { keyError = arena.client.errorMessage(e as { status?: number; message?: string }); }

  const competitions = await Promise.all(ecs.map(async (ec): Promise<ArenaMonitorCompetition> => {
    const { partnerEventId, challenges } = linkOf(kind, ec);
    const roster = await arenaRoster(kind, ec);
    const playersOf = new Map<string, Player[]>();
    for (const p of roster.players) playersOf.set(p.teamId, [...(playersOf.get(p.teamId) ?? []), p]);
    const base: ArenaMonitorCompetition = {
      ecId: ec.id, code: ec.competition.code, name: ec.competition.name, partnerEventId,
      challenges: challenges.map(c => ({ ...c, registered: 0, played: 0 })),
      teams: [], teamsInEvent: roster.teams.length, teamsWithAccount: playersOf.size, unmatched: 0, error: null,
    };
    if (challenges.length === 0) return base;

    const rows = new Map<string, ArenaMonitorTeam>();
    const rowFor = (teamId: string) => {
      let r = rows.get(teamId);
      if (!r) {
        const t = roster.teams.find(x => x.id === teamId)!;
        const c = t.contingent;
        r = {
          teamId, teamName: t.name, contingentName: c.name,
          stateName: c.state?.name ?? c.school?.state?.name ?? c.higherInstitution?.state?.name ?? null,
          players: (playersOf.get(teamId) ?? []).map(p => p.name ?? "Akaun pasukan"),
          hasAccount: playersOf.has(teamId),
          registeredAt: {}, progress: {},
        };
        rows.set(teamId, r);
      }
      return r;
    };
    for (const [teamId, m] of roster.registeredAt)
      for (const [cid, at] of m) if (challenges.some(c => c.id === cid)) rowFor(teamId).registeredAt[cid] = at.toISOString();

    let error: string | null = null;
    const unmatched = new Set<string>();
    if (keyEventId && partnerEventId && keyEventId !== partnerEventId) {
      error = `Cabaran pertandingan ini dipilih daripada acara ${arena.name} lain — kunci API semasa tidak boleh membaca keputusannya. Pilih semula cabaran dalam konfigurasi pertandingan.`;
    } else if (keyError) {
      error = keyError;
    } else {
      try {
        const scores = await Promise.all(challenges.map(c => arena.client.challengeScores(c.id)));
        challenges.forEach((c, i) => {
          for (const s of scores[i]) {
            const p = roster.match(s);
            if (!p) { unmatched.add(s.userUuid); continue; }
            const r = rowFor(p.teamId);
            const next = progressOf(s);
            const prev = r.progress[c.id];
            // Several players in a team: keep the best result.
            const rank = (x: ArenaProgress) => (x.status === "completed" ? 2 : x.status === "attempted" ? 1 : 0);
            if (!prev || rank(next) > rank(prev) || (rank(next) === rank(prev) && (next.score ?? -1) > (prev.score ?? -1)))
              r.progress[c.id] = next;
          }
        });
      } catch (e) {
        error = arena.client.errorMessage(e as { status?: number; message?: string });
      }
    }

    const teams = [...rows.values()].sort((a, b) => a.teamName.localeCompare(b.teamName));
    return {
      ...base,
      challenges: challenges.map(c => ({
        ...c,
        registered: teams.filter(t => t.registeredAt[c.id]).length,
        played: teams.filter(t => t.progress[c.id]).length,
      })),
      teams, unmatched: unmatched.size, error,
    };
  }));
  return { competitions, keyEventId, keyError };
}

/** Does the event have a competition linked to this arena? (manage-page card) */
export async function eventHasArena(kind: ArenaKind, eventSlug: string): Promise<boolean> {
  const n = await db.eventCompetition.count({ where: { event: { slug: eventSlug }, parentId: null, ...linkedWhere(kind) } });
  return n > 0;
}
