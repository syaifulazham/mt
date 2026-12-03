/**
 * Certificates → Generator: turn a recipient source into certificate rows for a
 * template's current version.
 *
 * Sources:
 *   EVENT_PARTICIPANTS — members of accepted teams of an event (online events:
 *                        every team not rejected), optionally attended only
 *   EVENT_WINNERS      — ranked members from the event's results, rank range,
 *                        verified judging only by default
 *   EVENT_WINNERS_PREGEN — pre-event "Pencapaian Acara": blank certificates
 *                        (DRAFT, hidden from portals) for every competition ×
 *                        rank × (state) × team member slot, so they can be
 *                        printed early; after the event src/lib/certificates/
 *                        pregen.ts ties each slot to the actual winner
 *
 *   CONTINGENT_PARTICIPATION — "Penyertaan Kontinjen": not tied to an event —
 *                        one certificate per contingent with at least one
 *                        active team (with members) registered in a
 *                        competition; the recipient is the school /
 *                        institution, else the contingent
 *
 * Walk-in competitions never get certificates: both event sources cover the
 * event's registered (EventCompetition) competitions only.
 *   ALL_REGISTERED     — every registered participant (optionally by contingent type)
 *   CUSTOM             — rows pasted by the organizer
 *   GENERAL            — "Penyertaan Umum": the organizer only sets the template;
 *                        contingent managers issue the certificates themselves
 *                        from the manager portal (Sijil → School / Contingent
 *                        Level Cert), per competition, for the participants they
 *                        tick. Always distributed at Peringkat Sekolah. Running
 *                        the job from the organizer page issues nothing.
 *
 * Every source can override the event name printed on the certificate.
 * Jobs run in batches (offset/limit) so the page can show progress, and each
 * certificate carries meta.genKey so re-running a job never issues twice for
 * the same template.
 *
 * The certificate row is a snapshot (see the archival contract in AGENTS.md):
 * names are copied in, ids are soft references only.
 */
import { CertTargetType, Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { computeCompetitionResults, internationalRankings, type RankingEntry } from "@/lib/resultsRankings";
import { compareScoreTime, isUnscored } from "@/lib/sharedRank";
import { resolveResultScope } from "@/lib/resultScope";
import { gradeOf, gradePrintLabel } from "@/lib/class-grade";
import { gradesByTeam } from "@/lib/class-grade-server";
import { allocateSerial, newUniqueCode } from "./serial";

export const GENERATOR_SOURCES = ["EVENT_PARTICIPANTS", "EVENT_WINNERS", "EVENT_WINNERS_TRAINERS", "EVENT_WINNERS_SCHOOLS", "EVENT_WINNERS_PREGEN", "CONTINGENT_PARTICIPATION", "ALL_REGISTERED", "TRAINERS", "MANAGERS", "CUSTOM", "GENERAL"] as const;
export type GeneratorSource = (typeof GENERATOR_SOURCES)[number];

/** Where issued certificates are offered on the portals (Certificates → Distribution). */
export const DISTRIBUTION_LEVELS = ["NONE", "SCHOOL", "STATE", "NATIONAL"] as const;
export type DistributionLevel = (typeof DISTRIBUTION_LEVELS)[number];
export const DISTRIBUTION_LABEL: Record<DistributionLevel, string> = {
  NONE: "Tiada", SCHOOL: "Peringkat Sekolah", STATE: "Peringkat Negeri", NATIONAL: "Peringkat Kebangsaan",
};

export type CustomRow = {
  name: string; ic?: string; contingent?: string; school?: string; state?: string;
  team?: string; competition?: string; competitionCode?: string; award?: string; rank?: number | null;
};

export type GeneratorConfig = {
  /** The organizer's own name for this generator, shown on its card. */
  label?: string;
  /** The card's colour on the Generator page: a preset key (sky, emerald…) or "#rrggbb". */
  cardColor?: string;
  /** The first of eventIds (kept for older readers and single-event sources). */
  eventId?: string;
  /**
   * EVENT_PARTICIPANTS / EVENT_WINNERS: every event the recipients come from,
   * resolved one after another (each with its own event name and keys).
   */
  eventIds?: string[];
  /**
   * Several events: true = one certificate per person × competition (the
   * first chosen event they appear in wins); false / absent = one per event.
   */
  onePerCompetition?: boolean;
  /**
   * EVENT_PARTICIPANTS: which of each event's teams count, by event id. An
   * event without a rule uses attendedOnly and its scope's default (ONLINE:
   * every team not rejected; otherwise accepted teams).
   */
  eventRules?: Record<string, EventRule>;
  /** Limit to these competition codes (empty / absent = all of the event's). */
  competitionCodes?: string[];
  attendedOnly?: boolean;              // EVENT_PARTICIPANTS
  rankFrom?: number; rankTo?: number;  // EVENT_WINNERS
  verifiedOnly?: boolean;              // EVENT_WINNERS (default true)
  /**
   * EVENT_WINNERS: CONFIG — each competition as Penghakiman → Konfigurasi
   * keputusan says (national or per state, like the Keputusan page); rank
   * across the whole event (local teams); within each state; or INTERNATIONAL —
   * the Antarabangsa ranking (top 2 of each country, Malaysia included, ranked
   * together; see internationalRankings).
   */
  resultsBy?: ResultsBy;
  /**
   * EVENT_WINNERS*: rank within each class grade (Darjah / Tingkatan) — and
   * within each state too when ranked by state — e.g. Asia Spark quizzes set
   * per grade. A team's grade is its highest member's.
   */
  rankByGrade?: boolean;
  /** The competition codes rankByGrade applies to (absent = all of the generator's). */
  rankByGradeCodes?: string[];
  contingentType?: string;             // ALL_REGISTERED: SCHOOL | HIGHER | INDEPENDENT | INTERNATIONAL
  rows?: CustomRow[];                  // CUSTOM
  /** Printed instead of the event's own name. */
  eventNameOverride?: string;
  /** Portal column the certificates appear under; NONE = not distributed. */
  distributionLevel?: DistributionLevel;
};

export type EventRule = {
  /** Registered teams: ACCEPTED = accepted only; NOT_REJECTED = every team not rejected; NONE = none. */
  acceptance?: "ACCEPTED" | "NOT_REJECTED" | "NONE";
  /** Registered teams checked in at the counter (attendedAt) only. */
  attendedOnly?: boolean;
  /**
   * Walk-in competitions: NONE (default) = none; CONFIRMED = confirmed
   * registrations; NOT_REJECTED = every one not rejected or cancelled. A team
   * walk-in gives a certificate to each member of its team.
   */
  walkIn?: "NONE" | "CONFIRMED" | "NOT_REJECTED";
  /** Printed instead of this event's name (beats the generator-wide eventNameOverride). */
  eventName?: string;
};

export type Recipient = {
  key: string;                         // stable per (source, event, competition, person)
  recipientType?: "PARTICIPANT" | "TRAINER" | "CONTINGENT" | "MANAGER" | "OTHER";
  participantId: string | null;
  name: string; ic: string | null;
  contingentId: string | null; contingentName: string | null;
  schoolName: string | null; stateName: string | null;
  /** Foreign recipients' country; Malaysia too in INTERNATIONAL results. */
  countryName?: string | null;
  teamId: string | null; teamName: string | null;
  competitionId: string | null; competitionName: string | null; competitionCode: string | null;
  eventId: string | null; eventName: string | null;
  awardTitle: string | null; rank: number | null;
  /** Printed by the class_grade token: the participant's own grade, or (trainers / schools ranked by grade) the team's. */
  classGrade?: string | null;
  /** EVENT_WINNERS: the state the rank is within ("-" = national) — matches a pre-event slot. */
  slotState?: string;
  /** EVENT_WINNERS ranked by class grade: the grade key the rank is within — matches a pre-event slot. */
  slotGrade?: string;
  /** Pre-event blanks are DRAFT (never on the portals); everything else READY. */
  status?: "DRAFT" | "READY";
  /** Extra meta stored with the certificate (pre-event slot details). */
  extraMeta?: Record<string, unknown>;
};

/** A pre-event slot: one blank certificate for competition × rank × state × team member. */
/**
 * A pre-event slot: one blank certificate for competition × state × rank ×
 * team member — and × class grade (`grade` = its key, `gradeLabel` printed)
 * for competitions ranked by grade.
 */
export type PregenSlot = { compId: string; stateId: string | null; rank: number; member: number; walkIn?: boolean; grade?: string; gradeLabel?: string };

export const BATCH_SIZE = 250;

export type ResultsBy = "CONFIG" | "NATIONAL" | "STATE" | "INTERNATIONAL";
export const RESULTS_BY: ResultsBy[] = ["CONFIG", "NATIONAL", "STATE", "INTERNATIONAL"];

/**
 * A generator's settings from a request body, cleaned and checked (create and
 * edit share it). Returns the error to show instead when they don't hold.
 */
export function normalizeConfig(source: GeneratorSource, raw: GeneratorConfig | undefined): { cfg: GeneratorConfig } | { error: string } {
  // Trainers / Contingent Manager Portal users: no event and no portal distribution
  const personSource = source === "TRAINERS" || source === "MANAGERS" || source === "CONTINGENT_PARTICIPATION";
  const general = source === "GENERAL";
  const ids = personSource || general ? [] : [...new Set((raw?.eventIds?.length ? raw.eventIds : [raw?.eventId]).filter((x): x is string => !!x))];
  // Pre-event blanks are matched to winners per event (pregen.ts): one event only.
  if (ids.length > 1 && !MULTI_EVENT_SOURCES.includes(source))
    return { error: "Sumber data ini menyokong satu acara sahaja." };
  const cfg: GeneratorConfig = {
    label:             raw?.label?.trim().slice(0, 120) || undefined,
    cardColor:         raw?.cardColor && /^(#[0-9a-fA-F]{6}|[a-z]{2,16})$/.test(raw.cardColor) && raw.cardColor !== "default" ? raw.cardColor : undefined,
    eventId:           ids[0],
    eventIds:          ids.length > 1 ? ids : undefined,
    onePerCompetition: ids.length > 1 && !!raw?.onePerCompetition || undefined,
    eventRules:        PARTICIPATION_SOURCES.includes(source) || WINNER_SOURCES.includes(source) || source === "EVENT_WINNERS_PREGEN" ? cleanRules(raw?.eventRules, ids) : undefined,
    competitionCodes:  raw?.competitionCodes?.filter(Boolean),
    attendedOnly:      !!raw?.attendedOnly,
    rankFrom:          raw?.rankFrom ? Math.max(1, Math.floor(raw.rankFrom)) : undefined,
    rankTo:            raw?.rankTo ? Math.max(1, Math.floor(raw.rankTo)) : undefined,
    verifiedOnly:      raw?.verifiedOnly !== false,
    resultsBy:         RESULTS_BY.includes(raw?.resultsBy as ResultsBy) ? raw!.resultsBy : "NATIONAL",
    rankByGrade:       GRADE_SOURCES.includes(source) && !!raw?.rankByGrade || undefined,
    rankByGradeCodes:  GRADE_SOURCES.includes(source) && raw?.rankByGrade && raw.rankByGradeCodes?.length
      ? [...new Set(raw.rankByGradeCodes.filter(c => typeof c === "string" && c))] : undefined,
    contingentType:    raw?.contingentType || undefined,
    rows:              source === "CUSTOM" ? (raw?.rows ?? []).slice(0, 20000) : undefined,
    eventNameOverride: raw?.eventNameOverride?.trim() || undefined,
    // General participation is the manager portal's Peringkat Sekolah column, always.
    distributionLevel: general ? "SCHOOL"
      : !personSource && DISTRIBUTION_LEVELS.includes(raw?.distributionLevel as DistributionLevel)
      ? raw!.distributionLevel : "NONE",
  };
  if (source === "EVENT_WINNERS_PREGEN" && cfg.resultsBy === "INTERNATIONAL")
    return { error: "Sijil pra-acara tidak menyokong keputusan antarabangsa." };
  if (cfg.rankByGrade && cfg.resultsBy === "INTERNATIONAL")
    return { error: "Kedudukan ikut darjah/tingkatan tidak menyokong keputusan antarabangsa." };
  if ((PARTICIPATION_SOURCES.includes(source) || WINNER_SOURCES.includes(source) || source === "EVENT_WINNERS_PREGEN") && !cfg.eventId)
    return { error: "Pilih acara." };
  if (cfg.rankFrom && cfg.rankTo && cfg.rankTo < cfg.rankFrom)
    return { error: "Julat kedudukan tidak sah." };
  return { cfg };
}

function cleanRules(raw: Record<string, EventRule> | undefined, ids: string[]): Record<string, EventRule> | undefined {
  if (!raw) return undefined;
  const out: Record<string, EventRule> = {};
  for (const id of ids) {
    const r = raw[id];
    if (!r) continue;
    out[id] = {
      acceptance: r.acceptance === "NOT_REJECTED" || r.acceptance === "ACCEPTED" || r.acceptance === "NONE" ? r.acceptance : undefined,
      attendedOnly: !!r.attendedOnly,
      walkIn: r.walkIn === "CONFIRMED" || r.walkIn === "NOT_REJECTED" ? r.walkIn : undefined,
      eventName: r.eventName?.trim().slice(0, 200) || undefined,
    };
  }
  return Object.keys(out).length ? out : undefined;
}

/** Sources whose recipients may come from several events. */
export const MULTI_EVENT_SOURCES: GeneratorSource[] = ["EVENT_PARTICIPANTS", "EVENT_WINNERS", "EVENT_WINNERS_TRAINERS", "EVENT_WINNERS_SCHOOLS"];
/** Penyertaan from the events' counted teams (Peserta Acara). */
export const PARTICIPATION_SOURCES: GeneratorSource[] = ["EVENT_PARTICIPANTS"];
/** Pencapaian Acara: winners themselves, the winning teams' trainers, or their schools / contingents. */
export const WINNER_SOURCES: GeneratorSource[] = ["EVENT_WINNERS", "EVENT_WINNERS_TRAINERS", "EVENT_WINNERS_SCHOOLS"];
/** Sources that can rank by class grade (pre-event blanks are printed per grade). */
const GRADE_SOURCES: GeneratorSource[] = [...WINNER_SOURCES, "EVENT_WINNERS_PREGEN"];

/** Which teams of an event count by default, from its scope. */
export const defaultAcceptance = (scope: string): "ACCEPTED" | "NOT_REJECTED" =>
  scope.startsWith("ONLINE") ? "NOT_REJECTED" : "ACCEPTED";

/** A generator's events, in order (one for older configs). */
export const configEventIds = (cfg: GeneratorConfig): string[] =>
  cfg.eventIds?.length ? cfg.eventIds : cfg.eventId ? [cfg.eventId] : [];

export function awardTitleForRank(rank: number): string {
  return rank === 1 ? "TEMPAT PERTAMA" : `TEMPAT KE-${rank}`;
}

type PersonRow = {
  pid: string; name: string; ic: string | null;
  contingent_id: string | null; contingent_name: string | null; school_name: string | null; state_name: string | null;
  country_name: string | null;
  edu_level?: string | null; class_grade?: string | null;
};

// Contingent → school / state, resolved the way the rest of MT does (school, institution, own state)
const PERSON_JOINS = `
  JOIN contingents ct            ON ct.id = %CT%
  LEFT JOIN schools s            ON s.id = ct."schoolId"
  LEFT JOIN states ss            ON ss.id = s."stateId"
  LEFT JOIN higher_institutions hi ON hi.id = ct."higherInstitutionId"
  LEFT JOIN states hs            ON hs.id = hi."stateId"
  LEFT JOIN states cs            ON cs.id = ct."stateId"
  LEFT JOIN countries co         ON co.id = ct."countryId"`;
/** A foreign contingent's country (none for Malaysian ones). */
const COUNTRY_COL = `CASE WHEN co."codeIso2" <> 'MY' THEN co.name END AS country_name`;
const PERSON_COLS = `p.id AS pid, p.name, p.ic, ct.id AS contingent_id, ct.name AS contingent_name,
  COALESCE(s.name, hi.name) AS school_name, COALESCE(ss.name, hs.name, cs.name) AS state_name, ${COUNTRY_COL},
  p."eduLevel"::text AS edu_level, p."classGrade" AS class_grade`;

async function eventName(cfg: GeneratorConfig): Promise<string | null> {
  // This event's own name override, then the generator's, then the event's name.
  const own = cfg.eventId ? cfg.eventRules?.[cfg.eventId]?.eventName?.trim() : "";
  if (own) return own;
  if (cfg.eventNameOverride?.trim()) return cfg.eventNameOverride.trim();
  if (!cfg.eventId) return null;
  return (await db.event.findUnique({ where: { id: cfg.eventId }, select: { name: true } }))?.name ?? null;
}

/**
 * Pre-event slots of an event: every registered competition × rank (rankFrom–
 * rankTo) × team member (the competition's max team size; 1 for individual),
 * and × state for competitions ranked per state (Results by, or CONFIG →
 * Konfigurasi keputusan). The states are those of the competition's registered
 * local teams, resolved like the rankings do (contingent → school → institution).
 */
async function pregenSlots(cfg: GeneratorConfig) {
  const from = Math.max(1, cfg.rankFrom ?? 1), to = Math.max(from, cfg.rankTo ?? 3);
  const codes = cfg.competitionCodes?.length ? cfg.competitionCodes : null;
  const rule = cfg.eventRules?.[cfg.eventId!];
  const event = await db.event.findUnique({ where: { id: cfg.eventId! }, select: { scope: true } });
  const scope = String(event?.scope ?? "");
  type Comp = { id: string; code: string; name: string; participationType: string; maxTeamSize: number };
  // Pre-event slots are per competition (compId): judging splits share the original's.
  const ecs: { c: Comp; byState: boolean; walkIn: boolean; byGrade?: boolean }[] = [];
  if (rule?.acceptance !== "NONE")
    for (const ec of await db.eventCompetition.findMany({
      where: { eventId: cfg.eventId!, parentId: null },
      select: {
        resultScope: true, judgingMethod: true, duelConfig: true, rankByGrade: true,
        competition: { select: { id: true, code: true, name: true, participationType: true, maxTeamSize: true } },
      },
    }))
      ecs.push({ c: ec.competition, walkIn: false, byState: cfg.resultsBy === "STATE"
        || ((cfg.resultsBy ?? "CONFIG") === "CONFIG" && resolveResultScope(ec, scope) === "STATE"),
        // Ranked by class grade — as the winners side decides it (gradedFor in resolveOne).
        byGrade: (!!cfg.rankByGrade && (!cfg.rankByGradeCodes?.length || cfg.rankByGradeCodes.includes(ec.competition.code)))
          || ((cfg.resultsBy ?? "CONFIG") === "CONFIG" && ec.rankByGrade) });
  // Walk-in competitions (when the event's rule includes them): always ranked nationally.
  if ((rule?.walkIn ?? "NONE") !== "NONE")
    for (const wc of await db.eventWalkInCompetition.findMany({
      where: { eventId: cfg.eventId! },
      select: { competition: { select: { id: true, code: true, name: true, participationType: true, maxTeamSize: true } } },
    }))
      ecs.push({ c: wc.competition, walkIn: true, byState: false });

  // States of each competition's local entrants: registered teams, and walk-in registrations.
  const states = await db.$queryRawUnsafe<{ comp_id: string; walk_in: boolean; state_id: string; state_name: string }[]>(`
    SELECT DISTINCT x.comp_id, x.walk_in, st.id AS state_id, st.name AS state_name FROM (
      SELECT t."competitionId" AS comp_id, false AS walk_in, t."contingentId" AS ct_id
      FROM team_events te JOIN teams t ON t.id = te."teamId"
      WHERE te."eventId" = $1 AND te.acceptance <> 'REJECT'
      UNION ALL
      SELECT ewc."competitionId", true, w."contingentId"
      FROM walkin_registrations w JOIN event_walkin_competitions ewc ON ewc.id = w."walkInCompetitionId"
      WHERE ewc."eventId" = $1 AND w.status NOT IN ('REJECTED', 'CANCELLED')
    ) x
    JOIN contingents ct ON ct.id = x.ct_id
    LEFT JOIN schools s ON s.id = ct."schoolId"
    LEFT JOIN higher_institutions hi ON hi.id = ct."higherInstitutionId"
    LEFT JOIN countries co ON co.id = ct."countryId"
    JOIN states st ON st.id = COALESCE(ct."stateId", s."stateId", hi."stateId")
    WHERE co.id IS NULL OR co."codeIso2" = 'MY'`, cfg.eventId);

  // Class grades of each graded competition's registered teams (a team's = its
  // highest member's), per state when it is ranked by state.
  const gradedIds = ecs.filter(e => e.byGrade && !e.walkIn).map(e => e.c.id);
  const gradeTeams = gradedIds.length ? await db.$queryRawUnsafe<{ team_id: string; comp_id: string; state_id: string | null }[]>(`
    SELECT t.id AS team_id, t."competitionId" AS comp_id, COALESCE(ct."stateId", s."stateId", hi."stateId") AS state_id
    FROM team_events te JOIN teams t ON t.id = te."teamId"
    JOIN contingents ct ON ct.id = t."contingentId"
    LEFT JOIN schools s ON s.id = ct."schoolId"
    LEFT JOIN higher_institutions hi ON hi.id = ct."higherInstitutionId"
    LEFT JOIN countries co ON co.id = ct."countryId"
    WHERE te."eventId" = $1 AND te.acceptance <> 'REJECT' AND t."competitionId" = ANY($2)
      AND (co.id IS NULL OR co."codeIso2" = 'MY')`, cfg.eventId, gradedIds) : [];
  const teamGrade = await gradesByTeam(gradeTeams.map(t => t.team_id));
  const gradesFor = (compId: string, stateId: string | null) => [...new Map(gradeTeams
    .filter(t => t.comp_id === compId && (stateId === null || t.state_id === stateId))
    // "9-9" = a team with no members (it can't win): no blanks for it.
    .map(t => teamGrade.get(t.team_id)!).filter(g => g && g.key !== "9-9").map(g => [g.key, g])).values()]
    .sort((a, b) => a.key.localeCompare(b.key));

  const out: (PregenSlot & { compCode: string; compName: string; stateName: string | null })[] = [];
  const list = ecs.filter(e => !codes || codes.includes(e.c.code))
    .sort((a, b) => Number(a.walkIn) - Number(b.walkIn) || a.c.code.localeCompare(b.c.code, undefined, { numeric: true }));
  for (const { c, byState, walkIn, byGrade } of list) {
    const groups: { id: string | null; name: string | null }[] = byState
      ? states.filter(x => x.comp_id === c.id && x.walk_in === walkIn).map(x => ({ id: x.state_id, name: x.state_name })).sort((a, b) => a.name!.localeCompare(b.name!))
      : [{ id: null, name: null }];
    const members = c.participationType === "INDIVIDUAL" ? 1 : Math.max(1, c.maxTeamSize);
    for (const g of groups) {
      // Graded: one set of blanks per class grade among this group's teams.
      const grades: ({ key: string; label: string } | null)[] = byGrade && !walkIn ? gradesFor(c.id, g.id) : [null];
      for (const grade of grades)
        for (let rank = from; rank <= to; rank++)
          for (let member = 1; member <= members; member++)
            out.push({ compId: c.id, compCode: c.code, compName: c.name, stateId: g.id, stateName: g.name, rank, member,
                       ...(walkIn && { walkIn: true }), ...(grade && { grade: grade.key, gradeLabel: grade.label }) });
    }
  }
  return out;
}

/**
 * One page of recipients plus the total, in a stable order. With several
 * events (eventIds), each event's recipients follow the previous event's, in
 * the order the events were chosen; keys carry the event id, so the same
 * person in two events gets a certificate for each.
 */
export async function resolveRecipients(
  source: GeneratorSource, cfg: GeneratorConfig, offset: number, limit: number,
): Promise<{ rows: Recipient[]; total: number }> {
  const ids = configEventIds(cfg);
  if (ids.length <= 1 || !MULTI_EVENT_SOURCES.includes(source)) return resolveOne(source, cfg, offset, limit);
  if (cfg.onePerCompetition) {
    const all = await uniqueAcrossEvents(source, cfg, ids);
    return { total: all.length, rows: all.slice(offset, offset + limit) };
  }
  const rows: Recipient[] = [];
  let total = 0;
  for (const eventId of ids) {
    const one: GeneratorConfig = { ...cfg, eventId, eventIds: undefined };
    // This event's slice of the requested page [offset, offset + limit); the
    // call also returns the event's total, which places the next event.
    const from = Math.max(0, offset - total), want = Math.max(0, offset + limit - total - from);
    const r = await resolveOne(source, one, from, want);
    rows.push(...r.rows);
    total += r.total;
  }
  return { rows, total };
}

/**
 * Every event's recipients, keeping only the first row of each person ×
 * competition (events in the chosen order). Needs the whole list to page, so
 * it is cached briefly — a generator run asks for it once per batch.
 */
const uniqueCache = new Map<string, { at: number; rows: Recipient[] }>();
async function uniqueAcrossEvents(source: GeneratorSource, cfg: GeneratorConfig, ids: string[]): Promise<Recipient[]> {
  const cacheKey = JSON.stringify([source, cfg]);
  const hit = uniqueCache.get(cacheKey);
  if (hit && Date.now() - hit.at < 120_000) return hit.rows;
  const seen = new Set<string>(), rows: Recipient[] = [];
  for (const eventId of ids)
    for (const r of (await resolveOne(source, { ...cfg, eventId, eventIds: undefined }, 0, 1_000_000)).rows) {
      const k = `${r.participantId ?? r.name}|${r.competitionId ?? r.competitionCode}`;
      if (seen.has(k)) continue;
      seen.add(k); rows.push(r);
    }
  for (const [k, v] of uniqueCache) if (Date.now() - v.at >= 120_000) uniqueCache.delete(k);
  uniqueCache.set(cacheKey, { at: Date.now(), rows });
  return rows;
}

async function resolveOne(
  source: GeneratorSource, cfg: GeneratorConfig, offset: number, limit: number,
): Promise<{ rows: Recipient[]; total: number }> {
  const evName = await eventName(cfg);
  const codes = cfg.competitionCodes?.length ? cfg.competitionCodes : null;

  if (PARTICIPATION_SOURCES.includes(source)) {
    if (!cfg.eventId) throw new Error("Pilih acara.");
    const params: unknown[] = [cfg.eventId];
    const codeFilter = codes ? (params.push(codes), `AND c.code = ANY($${params.length})`) : "";
    const rule = cfg.eventRules?.[cfg.eventId];
    const attended = (rule?.attendedOnly ?? cfg.attendedOnly) ? `AND te."attendedAt" IS NOT NULL` : "";
    // Physical events accept teams one by one; online events never do (their
    // teams stay PENDING), so there every team that isn't rejected takes part.
    // The event's own rule, when set, decides instead.
    const scope = (await db.event.findUnique({ where: { id: cfg.eventId }, select: { scope: true } }))?.scope ?? "";
    const acceptance = rule?.acceptance ?? defaultAcceptance(String(scope));
    const accepted = acceptance === "NOT_REJECTED" ? `te.acceptance <> 'REJECT'` : `te.acceptance = 'ACCEPT'`;
    const parts: string[] = [];
    if (acceptance !== "NONE") parts.push(`
        SELECT ${PERSON_COLS}, t.id AS team_id, t.name AS team_name, c.id AS comp_id, c.name AS comp_name, c.code AS comp_code, false AS walk_in
        FROM team_events te
        JOIN teams t         ON t.id = te."teamId"
        JOIN competitions c  ON c.id = t."competitionId"
        JOIN team_members tm ON tm."teamId" = t.id
        JOIN contestants p   ON p.id = tm."contestantId"
        ${PERSON_JOINS.replace("%CT%", `t."contingentId"`)}
        WHERE te."eventId" = $1 AND ${accepted} ${attended} ${codeFilter}`);
    // Walk-in competitions: the registered participant, or each member of the
    // walk-in's team (with their own contingent).
    const walkIn = rule?.walkIn ?? "NONE";
    if (walkIn !== "NONE") parts.push(`
        SELECT ${PERSON_COLS}, t.id AS team_id, t.name AS team_name, c.id AS comp_id, c.name AS comp_name, c.code AS comp_code, true AS walk_in
        FROM walkin_registrations w
        JOIN event_walkin_competitions ewc ON ewc.id = w."walkInCompetitionId"
        JOIN competitions c  ON c.id = ewc."competitionId"
        LEFT JOIN teams t    ON t.id = w."teamId"
        LEFT JOIN team_members tm ON tm."teamId" = t.id
        JOIN contestants p   ON p.id = COALESCE(tm."contestantId", w."participantId")
        ${PERSON_JOINS.replace("%CT%", `COALESCE(p."contingentId", w."contingentId")`)}
        WHERE ewc."eventId" = $1 AND ${walkIn === "CONFIRMED" ? `w.status = 'CONFIRMED'` : `w.status NOT IN ('REJECTED', 'CANCELLED')`} ${codeFilter}`);
    if (!parts.length) return { total: 0, rows: [] };
    const sql = `SELECT * FROM (${parts.join(" UNION ALL ")}) x`;
    const [{ n }] = await db.$queryRawUnsafe<{ n: number }[]>(`SELECT COUNT(*)::int AS n FROM (${sql}) y`, ...params);
    const rows = await db.$queryRawUnsafe<(PersonRow & { team_id: string | null; team_name: string | null; comp_id: string; comp_name: string; comp_code: string; walk_in: boolean })[]>(
      `${sql} ORDER BY walk_in, comp_code, team_name NULLS LAST, name, pid OFFSET ${offset} LIMIT ${limit}`, ...params);
    return {
      total: n,
      rows: rows.map(r => ({
        key: `${r.walk_in ? "walk" : "part"}:${cfg.eventId}:${r.comp_id}:${r.pid}`,
        participantId: r.pid, name: r.name, ic: r.ic,
        contingentId: r.contingent_id, contingentName: r.contingent_name, schoolName: r.school_name, stateName: r.state_name,
        countryName: r.country_name, classGrade: gradePrintLabel(r.edu_level, r.class_grade),
        teamId: r.team_id, teamName: r.team_name,
        competitionId: r.comp_id, competitionName: r.comp_name, competitionCode: r.comp_code,
        eventId: cfg.eventId!, eventName: evName, awardTitle: null, rank: null,
      })),
    };
  }

  if (WINNER_SOURCES.includes(source)) {
    if (!cfg.eventId) throw new Error("Pilih acara.");
    const from = Math.max(1, cfg.rankFrom ?? 1), to = Math.max(from, cfg.rankTo ?? 3);
    const verifiedOnly = cfg.verifiedOnly !== false;
    const intl    = cfg.resultsBy === "INTERNATIONAL";
    // Per state for this competition? CONFIG follows its Konfigurasi keputusan.
    // Walk-ins are always ranked nationally (Kebangsaan), even with "by state".
    const stateFor = (r: { resultScope: string; walkIn: boolean }) => !r.walkIn &&
      (cfg.resultsBy === "STATE" || (cfg.resultsBy === "CONFIG" && r.resultScope === "STATE"));
    // Registered competitions, and walk-in ones when the event's rule says so
    // (acceptance NONE = no registered; walkIn other than NONE = walk-ins too).
    const rule = cfg.eventRules?.[cfg.eventId];
    const results = [
      ...(rule?.acceptance === "NONE" ? [] : (await computeCompetitionResults(cfg.eventId, false, null)).map(r => ({ ...r, walkIn: false }))),
      ...((rule?.walkIn ?? "NONE") === "NONE" ? [] : (await computeCompetitionResults(cfg.eventId, true, null)).map(r => ({ ...r, walkIn: true }))),
    ].filter(r => !codes || codes.includes(r.code));

    // National: the event-wide rank. By state: re-rank each state's entries in
    // the same order (rankings are already sorted by score, then best time).
    // "Verified only" means the competition — or, by state, that state's own
    // judging row — is VERIFIED.
    //
    // International: the Antarabangsa ranking, with its own release rules —
    // Malaysia's teams once the competition is VERIFIED, foreign teams once its
    // Antarabangsa scope (or the competition) is. Without "verified only",
    // both parts are taken as they stand.
    // Rank by class grade — the generator's own switch, or with "ikut
    // konfigurasi" the competition's (Pertandingan → Kedudukan ikut darjah).
    // Each team's grade is its highest member's (individual: the participant's own).
    // The generator's switch covers only its listed competitions (none listed = all).
    // Walk-in results are never ranked by grade (their pre-event blanks aren't either).
    const gradedFor = (r: { rankByGrade: boolean; code: string; walkIn: boolean }) => !intl && !r.walkIn && (
      (!!cfg.rankByGrade && (!cfg.rankByGradeCodes?.length || cfg.rankByGradeCodes.includes(r.code)))
      || ((cfg.resultsBy ?? "CONFIG") === "CONFIG" && r.rankByGrade));
    const byGrade = results.some(gradedFor);
    type Grade = { key: string; label: string };
    const teamGrade = new Map<string, Grade>();
    const gradeKey = (r: { id: string; walkIn: boolean }, e: RankingEntry) => `${r.walkIn ? "w" : "r"}:${r.id}:${e.teamId}`;
    if (byGrade) {
      const ids = [...new Set(results.flatMap(r => r.rankings.flatMap(e => e.members.map(m => m.id))))];
      const people = new Map((ids.length ? await db.participant.findMany({
        where: { id: { in: ids } }, select: { id: true, eduLevel: true, classGrade: true },
      }) : []).map(p => [p.id, gradeOf(p.eduLevel, p.classGrade)]));
      for (const r of results) for (const e of r.rankings) {
        const gs = e.members.map(m => people.get(m.id)).filter((g): g is Grade => !!g)
          .sort((a, b) => b.key.localeCompare(a.key));
        teamGrade.set(gradeKey(r, e), gs[0] ?? { key: "9-9", label: "Tidak dinyatakan" });
      }
    }

    const ranked = results.flatMap((r): { r: typeof r; e: RankingEntry; rank: number; grade: Grade | null }[] => {
      if (intl)
        return internationalRankings(verifiedOnly ? r : { ...r, judgingStatus: "VERIFIED" }).map(e => ({ r, e, rank: e.rank, grade: null }));
      const byState = stateFor(r);
      const graded = gradedFor(r);
      if (!byState && !graded)
        return verifiedOnly && r.judgingStatus !== "VERIFIED" ? [] : r.rankings.map(e => ({ r, e, rank: e.rank, grade: null }));
      // Equal score and time share a rank within the state (and / or grade);
      // the event's sharedRankMode decides 1, 2, 2, 4 or 1, 2, 2, 3.
      const perGroup = new Map<string, { e: RankingEntry; rank: number; count: number }>();
      return r.rankings.flatMap(e => {
        const grade = graded ? teamGrade.get(gradeKey(r, e)) ?? null : null;
        if (isUnscored(e)) return []; // no score, no place
        const group = `${byState ? e.stateId ?? "-" : "-"}|${grade?.key ?? ""}`;
        const prev = perGroup.get(group);
        const count = (prev?.count ?? 0) + 1;
        const rank = !prev ? 1 : compareScoreTime(prev.e, e) === 0 ? prev.rank
          : r.rankMode === "DENSE" ? prev.rank + 1 : count;
        perGroup.set(group, { e, rank, count });
        const verified = r.judgingStatus === "VERIFIED" || (byState && !!e.stateId && r.verifiedStateIds.includes(e.stateId));
        return verifiedOnly && !verified ? [] : [{ r, e, rank, grade }];
      });
    });
    // Pencapaian Acara (Jurulatih / Sekolah): one certificate per winning team's
    // trainer, or per contingent among the winning team's members (a merged
    // state team gives each of its contingents one).
    if (source === "EVENT_WINNERS_TRAINERS" || source === "EVENT_WINNERS_SCHOOLS") {
      const won = ranked.filter(x => x.rank >= from && x.rank <= to);
      won.sort((a, b) => Number(a.r.walkIn) - Number(b.r.walkIn) || a.r.code.localeCompare(b.r.code)
        || (stateFor(a.r) ? (a.e.stateName ?? "").localeCompare(b.e.stateName ?? "") : 0)
        || (a.grade?.key ?? "").localeCompare(b.grade?.key ?? "")
        || a.rank - b.rank || a.e.teamName.localeCompare(b.e.teamName));
      // Walk-in results rank registrations; a team walk-in's team is the registration's.
      const walkRegIds = won.filter(x => x.r.walkIn).map(x => x.e.teamId);
      const regTeam = new Map((walkRegIds.length ? await db.walkInRegistration.findMany({
        where: { id: { in: walkRegIds } }, select: { id: true, teamId: true },
      }) : []).map(w => [w.id, w.teamId]));
      const teamOf = (x: (typeof won)[number]) => x.r.walkIn ? regTeam.get(x.e.teamId) ?? null : x.e.teamId;
      const compIds = new Map((await db.competition.findMany({
        where: { code: { in: [...new Set(won.map(x => x.r.code))] } }, select: { id: true, code: true },
      })).map(c => [c.code, c.id]));
      const keyBase = (x: (typeof won)[number]) =>
        `${intl ? "intl:" : ""}${x.r.walkIn ? "walk:" : ""}${cfg.eventId}:${x.r.code}${x.r.isSplit ? `~${x.r.id}` : ""}:${x.e.teamId}`;
      const base = (x: (typeof won)[number]) => ({
        participantId: null, teamId: teamOf(x), teamName: x.e.teamName,
        competitionId: compIds.get(x.r.code) ?? null, competitionName: x.r.name, competitionCode: x.r.code,
        eventId: cfg.eventId!, eventName: evName, awardTitle: awardTitleForRank(x.rank), rank: x.rank,
        slotState: !intl && stateFor(x.r) ? (x.e.stateId ?? "-") : "-",
        classGrade: x.grade?.label ?? null,
      });

      let all: Recipient[];
      if (source === "EVENT_WINNERS_TRAINERS") {
        const teamIds = [...new Set(won.map(teamOf).filter((t): t is string => !!t))];
        const trainers = teamIds.length ? await db.$queryRawUnsafe<(PersonRow & { team_id: string })[]>(`
          SELECT tt."teamId" AS team_id, tr.id AS pid, tr.name, tr.ic, ct.id AS contingent_id, ct.name AS contingent_name,
                 COALESCE(s.name, hi.name) AS school_name, COALESCE(ss.name, hs.name, cs.name) AS state_name, ${COUNTRY_COL}
          FROM team_trainers tt JOIN trainers tr ON tr.id = tt."trainerId"
          ${PERSON_JOINS.replace("%CT%", `tr."contingentId"`)}
          WHERE tt."teamId" = ANY($1) ORDER BY tr.name, tr.id`, teamIds) : [];
        const byTeam = new Map<string, typeof trainers>();
        for (const t of trainers) byTeam.set(t.team_id, [...(byTeam.get(t.team_id) ?? []), t]);
        // Keys end ":trainer:<id>", like the Jurulatih source's, so the
        // manager portal lists them under the trainer.
        all = won.flatMap(x => (byTeam.get(teamOf(x) ?? "") ?? []).map((t): Recipient => ({
          ...base(x), key: `wintr:${keyBase(x)}:trainer:${t.pid}`, recipientType: "TRAINER",
          name: t.name, ic: t.ic, contingentId: t.contingent_id, contingentName: t.contingent_name,
          schoolName: t.school_name, stateName: x.e.stateName ?? t.state_name, countryName: x.e.countryName ?? t.country_name,
        })));
      } else {
        const contingentsOf = (x: (typeof won)[number]) => {
          const ids = [...new Set(x.e.members.map(m => m.contingentId ?? x.e.contingentId).filter((c): c is string => !!c))];
          return ids.length ? ids : x.e.contingentId ? [x.e.contingentId] : [];
        };
        const ids = [...new Set(won.flatMap(contingentsOf))];
        const info = new Map((ids.length ? await db.$queryRawUnsafe<{ contingent_id: string; contingent_name: string; school_name: string | null; state_name: string | null; country_name: string | null }[]>(`
          SELECT ct.id AS contingent_id, ct.name AS contingent_name, COALESCE(s.name, hi.name) AS school_name,
                 COALESCE(ss.name, hs.name, cs.name) AS state_name, ${COUNTRY_COL}
          FROM unnest($1::text[]) AS x(cid) ${PERSON_JOINS.replace("%CT%", "x.cid")}`, ids) : []).map(c => [c.contingent_id, c]));
        all = won.flatMap(x => contingentsOf(x).map((cid): Recipient => {
          const c = info.get(cid);
          return {
            ...base(x), key: `winsch:${keyBase(x)}:${cid}`, recipientType: "CONTINGENT",
            // The school (or institution) is the recipient; the contingent name otherwise.
            name: c?.school_name ?? c?.contingent_name ?? "", ic: null,
            contingentId: cid, contingentName: c?.contingent_name ?? null, schoolName: c?.school_name ?? null,
            stateName: x.e.stateName ?? c?.state_name ?? null, countryName: x.e.countryName ?? c?.country_name ?? null,
          };
        }));
      }
      return { total: all.length, rows: all.slice(offset, offset + limit) };
    }

    const entries = ranked
      .filter(x => x.rank >= from && x.rank <= to)
      .flatMap(x => x.e.members.map(m => ({ ...x, pid: m.id })));
    entries.sort((a, b) => Number(a.r.walkIn) - Number(b.r.walkIn) || a.r.code.localeCompare(b.r.code)
      || (stateFor(a.r) ? (a.e.stateName ?? "").localeCompare(b.e.stateName ?? "") : 0)
      || (a.grade?.key ?? "").localeCompare(b.grade?.key ?? "")
      || a.rank - b.rank || a.e.teamName.localeCompare(b.e.teamName));
    const page = entries.slice(offset, offset + limit);

    const people = page.length ? await db.$queryRawUnsafe<PersonRow[]>(`
      SELECT ${PERSON_COLS} FROM contestants p ${PERSON_JOINS.replace("%CT%", `p."contingentId"`)}
      WHERE p.id = ANY($1)`, page.map(x => x.pid)) : [];
    const byId = new Map(people.map(p => [p.pid, p]));
    const compIds = new Map((await db.competition.findMany({
      where: { code: { in: [...new Set(page.map(x => x.r.code))] } }, select: { id: true, code: true },
    })).map(c => [c.code, c.id]));

    return {
      total: entries.length,
      rows: page.map(({ r, e, pid, rank, grade }) => {
        const p = byId.get(pid);
        return {
          // International awards are a separate achievement from the national /
          // state ones, so they get their own key: a Malaysian winner in both
          // gets two certificates on the same template, never one overwritten.
          // An added judging split keys on its own row, so its winners never overwrite the original's.
          // Walk-in winners key on "win:walk:" — their own, and marked walk-in on the portals.
          key: `${intl ? "win-intl" : "win"}:${r.walkIn ? "walk:" : ""}${cfg.eventId}:${r.code}${r.isSplit ? `~${r.id}` : ""}:${pid}`,
          participantId: pid, name: p?.name ?? e.members.find(m => m.id === pid)?.name ?? "", ic: p?.ic ?? null,
          // A merged state team's members each keep their own contingent.
          contingentId: e.members.find(m => m.id === pid)?.contingentId ?? e.contingentId,
          contingentName: e.members.find(m => m.id === pid)?.contingentName ?? e.contingentName,
          schoolName: p?.school_name ?? null, stateName: e.stateName ?? p?.state_name ?? null,
          countryName: e.countryName ?? p?.country_name ?? null,
          teamId: e.teamId, teamName: e.teamName,
          competitionId: compIds.get(r.code) ?? null, competitionName: r.name, competitionCode: r.code,
          eventId: cfg.eventId!, eventName: evName, awardTitle: awardTitleForRank(rank), rank,
          slotState: !intl && stateFor(r) ? (e.stateId ?? "-") : "-",
          slotGrade: grade?.key,
          // Ranked by grade: the grade they were ranked in (a team's is its highest
          // member's); otherwise their own.
          classGrade: grade?.label ?? gradePrintLabel(p?.edu_level, p?.class_grade),
        };
      }),
    };
  }

  if (source === "EVENT_WINNERS_PREGEN") {
    if (!cfg.eventId) throw new Error("Pilih acara.");
    if (cfg.resultsBy === "INTERNATIONAL") throw new Error("Sijil pra-acara tidak menyokong keputusan antarabangsa.");
    const slots = await pregenSlots(cfg);
    return {
      total: slots.length,
      rows: slots.slice(offset, offset + limit).map(s => ({
        // Walk-in slots key on "pre:<event>:walk:" — their own, and yellow on the portals once linked.
        // Graded slots add ":g<grade>" before the rank; ungraded keys stay as they always were.
        key: `pre:${cfg.eventId}:${s.walkIn ? "walk:" : ""}${s.compId}:${s.stateId ?? "-"}:${s.grade ? `g${s.grade}:` : ""}${s.rank}:${s.member}`,
        participantId: null, name: "", ic: null,
        contingentId: null, contingentName: null, schoolName: null, stateName: s.stateName,
        teamId: null, teamName: null,
        competitionId: s.compId, competitionName: s.compName, competitionCode: s.compCode,
        eventId: cfg.eventId!, eventName: evName, awardTitle: awardTitleForRank(s.rank), rank: s.rank,
        classGrade: s.gradeLabel ?? null,
        status: "DRAFT" as const,
        extraMeta: { pregen: { compId: s.compId, stateId: s.stateId, rank: s.rank, member: s.member, ...(s.walkIn && { walkIn: true }),
                               ...(s.grade && { grade: s.grade, gradeLabel: s.gradeLabel }) } satisfies PregenSlot },
      })),
    };
  }

  if (source === "ALL_REGISTERED") {
    const params: unknown[] = [];
    const typeFilter = cfg.contingentType ? (params.push(cfg.contingentType), `WHERE ct."contingentType"::text = $1`) : "";
    const sql = `SELECT ${PERSON_COLS} FROM contestants p ${PERSON_JOINS.replace("%CT%", `p."contingentId"`)} ${typeFilter}`;
    const [{ n }] = await db.$queryRawUnsafe<{ n: number }[]>(`SELECT COUNT(*)::int AS n FROM (${sql}) y`, ...params);
    const rows = await db.$queryRawUnsafe<PersonRow[]>(`${sql} ORDER BY p.id OFFSET ${offset} LIMIT ${limit}`, ...params);
    return {
      total: n,
      rows: rows.map(r => ({
        key: `all:${r.pid}`,
        participantId: r.pid, name: r.name, ic: r.ic,
        contingentId: r.contingent_id, contingentName: r.contingent_name, schoolName: r.school_name, stateName: r.state_name,
        countryName: r.country_name,
        teamId: null, teamName: null, competitionId: null, competitionName: null, competitionCode: null,
        eventId: cfg.eventId ?? null, eventName: evName, awardTitle: null, rank: null,
      })),
    };
  }

  if (source === "CONTINGENT_PARTICIPATION") {
    // Not tied to an event: every contingent registered in at least one
    // competition (an active team with members). Only the event-name override applies.
    const sql = `SELECT ct.id AS contingent_id, ct.name AS contingent_name, COALESCE(s.name, hi.name) AS school_name,
                        COALESCE(ss.name, hs.name, cs.name) AS state_name, ${COUNTRY_COL}
                 FROM (SELECT DISTINCT t."contingentId" AS cid FROM teams t
                       WHERE t.status = 'ACTIVE' AND EXISTS (SELECT 1 FROM team_members tm WHERE tm."teamId" = t.id)) x
                 ${PERSON_JOINS.replace("%CT%", "x.cid")}`;
    const [{ n }] = await db.$queryRawUnsafe<{ n: number }[]>(`SELECT COUNT(*)::int AS n FROM (${sql}) y`);
    const rows = await db.$queryRawUnsafe<{ contingent_id: string; contingent_name: string; school_name: string | null; state_name: string | null; country_name: string | null }[]>(
      `SELECT * FROM (${sql}) y ORDER BY state_name NULLS LAST, COALESCE(school_name, contingent_name), contingent_id OFFSET ${offset} LIMIT ${limit}`);
    return {
      total: n,
      rows: rows.map((r): Recipient => ({
        key: `contingent:${r.contingent_id}`, recipientType: "CONTINGENT",
        participantId: null, name: r.school_name ?? r.contingent_name, ic: null,
        contingentId: r.contingent_id, contingentName: r.contingent_name, schoolName: r.school_name, stateName: r.state_name,
        countryName: r.country_name,
        teamId: null, teamName: null, competitionId: null, competitionName: null, competitionCode: null,
        eventId: null, eventName: cfg.eventNameOverride?.trim() || null, awardTitle: null, rank: null,
      })),
    };
  }

  if (source === "TRAINERS" || source === "MANAGERS") {
    // Not tied to an event: every registered trainer, or every Contingent
    // Manager Portal user (one certificate per person, with their first
    // contingent printed). Only the event-name override applies.
    const sql = source === "TRAINERS"
      ? `SELECT tr.id AS pid, tr.name, tr.ic, ct.id AS contingent_id, ct.name AS contingent_name,
                COALESCE(s.name, hi.name) AS school_name, COALESCE(ss.name, hs.name, cs.name) AS state_name, ${COUNTRY_COL}
         FROM trainers tr ${PERSON_JOINS.replace("%CT%", `tr."contingentId"`)}`
      : `SELECT mp.id AS pid, mp.name, NULL::text AS ic, ct.id AS contingent_id, ct.name AS contingent_name,
                COALESCE(s.name, hi.name) AS school_name, COALESCE(ss.name, hs.name, cs.name) AS state_name, ${COUNTRY_COL}
         FROM manager_profiles mp
         LEFT JOIN LATERAL (
           SELECT cm."contingentId" FROM contingent_managers cm
           WHERE cm."managerId" = mp.id AND cm.status = 'ACTIVE' ORDER BY cm."createdAt" LIMIT 1
         ) first_cm ON true
         ${PERSON_JOINS.replace("JOIN contingents ct ", "LEFT JOIN contingents ct ").replace("%CT%", `first_cm."contingentId"`)}
         WHERE mp."deletedAt" IS NULL`;
    const [{ n }] = await db.$queryRawUnsafe<{ n: number }[]>(`SELECT COUNT(*)::int AS n FROM (${sql}) y`);
    const rows = await db.$queryRawUnsafe<PersonRow[]>(`${sql} ORDER BY state_name NULLS LAST, contingent_name NULLS LAST, name, pid OFFSET ${offset} LIMIT ${limit}`);
    const trainers = source === "TRAINERS";
    return {
      total: n,
      rows: rows.map(r => ({
        key: `${trainers ? "trainer" : "manager"}:${r.pid}`,
        recipientType: trainers ? "TRAINER" as const : "MANAGER" as const,
        participantId: null, name: r.name, ic: r.ic,
        contingentId: r.contingent_id, contingentName: r.contingent_name, schoolName: r.school_name, stateName: r.state_name,
        countryName: r.country_name,
        teamId: null, teamName: null, competitionId: null, competitionName: null, competitionCode: null,
        eventId: null, eventName: cfg.eventNameOverride?.trim() || null, awardTitle: null, rank: null,
      })),
    };
  }

  // GENERAL: recipients are chosen by managers on the portal (generalRecipients).
  if (source === "GENERAL") return { total: 0, rows: [] };

  // CUSTOM
  const all = (cfg.rows ?? []).filter(r => r.name?.trim());
  return {
    total: all.length,
    rows: all.slice(offset, offset + limit).map(r => {
      const norm = (v?: string | null) => (v ?? "").trim().toUpperCase();
      return {
        key: `custom:${norm(r.name)}:${norm(r.ic)}:${norm(r.competitionCode ?? r.competition)}`,
        participantId: null, name: r.name.trim(), ic: r.ic?.trim() || null,
        contingentId: null, contingentName: r.contingent?.trim() || null, schoolName: r.school?.trim() || null,
        stateName: r.state?.trim() || null, teamId: null, teamName: r.team?.trim() || null,
        competitionId: null, competitionName: r.competition?.trim() || null, competitionCode: r.competitionCode?.trim() || null,
        eventId: cfg.eventId ?? null, eventName: evName,
        awardTitle: r.award?.trim() || (r.rank ? awardTitleForRank(r.rank) : null), rank: r.rank ?? null,
      };
    }),
  };
}

/** Key of a General participation certificate: one per (competition, participant), whatever the template. */
export const generalKey = (competitionId: string, participantId: string) => `general:${competitionId}:${participantId}`;

/**
 * GENERAL: recipients for the participants a manager ticked in one
 * competition. Only participants of `contingentIds` are returned (the caller
 * checks they are on the competition's roster — src/lib/certificates/general.ts);
 * the team they compete in is printed when they have one.
 */
export async function generalRecipients(
  cfg: GeneratorConfig, competitionId: string, participantIds: string[], contingentIds: string[],
): Promise<Recipient[]> {
  if (!participantIds.length || !contingentIds.length) return [];
  const rows = await db.$queryRawUnsafe<(PersonRow & { team_id: string | null; team_name: string | null; comp_id: string; comp_name: string; comp_code: string })[]>(`
    SELECT ${PERSON_COLS}, tm.team_id, tm.team_name, c.id AS comp_id, c.name AS comp_name, c.code AS comp_code
    FROM contestants p
    JOIN competitions c ON c.id = $1
    ${PERSON_JOINS.replace("%CT%", `p."contingentId"`)}
    LEFT JOIN LATERAL (
      SELECT t.id AS team_id, t.name AS team_name FROM teams t
      JOIN team_members m ON m."teamId" = t.id
      WHERE t."competitionId" = $1 AND m."contestantId" = p.id
      ORDER BY t."createdAt" LIMIT 1
    ) tm ON true
    WHERE p."contingentId" = ANY($2) AND p.id = ANY($3)`, competitionId, contingentIds, participantIds);
  const evName = cfg.eventNameOverride?.trim() || null;
  return rows.map(r => ({
    key: generalKey(r.comp_id, r.pid),
    participantId: r.pid, name: r.name, ic: r.ic,
    contingentId: r.contingent_id, contingentName: r.contingent_name, schoolName: r.school_name, stateName: r.state_name,
    countryName: r.country_name,
    teamId: r.team_id, teamName: r.team_name,
    competitionId: r.comp_id, competitionName: r.comp_name, competitionCode: r.comp_code,
    eventId: null, eventName: evName, awardTitle: null, rank: null,
  }));
}

/** The snapshot fields a recipient contributes to its certificate row. */
export function snapshotOf(r: Recipient) {
  return {
    recipientName: r.name, recipientType: r.recipientType ?? (r.participantId ? "PARTICIPANT" as const : "OTHER" as const), recipientIc: r.ic,
    contingentName: r.contingentName, schoolName: r.schoolName, stateName: r.stateName, countryName: r.countryName ?? null,
    teamName: r.teamName,
    competitionName: r.competitionName, competitionCode: r.competitionCode, eventName: r.eventName,
    awardTitle: r.awardTitle, rank: r.rank, classGrade: r.classGrade ?? null,
    participantId: r.participantId, contingentId: r.contingentId, teamId: r.teamId,
    eventId: r.eventId, competitionId: r.competitionId,
  };
}

/**
 * Issue one batch: certificates for `rows` against the template's current
 * version, skipping recipients already issued for this template — or, with
 * `refresh`, rewriting those certificates' snapshot from the current data
 * (serial number, verification code, issue date and version unchanged).
 */
export async function issueBatch(opts: {
  jobId: string; templateId: string; rows: Recipient[]; createdBy: string; refresh?: boolean;
  distributionLevel?: DistributionLevel;
}): Promise<{ created: number; skipped: number; updated: number }> {
  const distLevel = opts.distributionLevel ?? "NONE";
  const template = await db.certTemplate.findUnique({
    where: { id: opts.templateId },
    include: { season: { select: { id: true, serialPrefix: true, archivedAt: true } } },
  });
  if (!template) throw new Error("Templat tidak dijumpai.");
  if (!template.currentVersionId) throw new Error("Templat belum diterbitkan (publish) — tiada versi untuk dijana.");
  if (template.season.archivedAt) throw new Error("Musim templat ini telah diarkibkan.");

  const genKeys = opts.rows.map(r => `${template.id}:${r.key}`);
  // A winner already tied to a pre-event blank (meta.winKey) counts as issued.
  const existing = genKeys.length ? await db.$queryRaw<{ k: string; w: string | null; id: string; status: string; linked: boolean }[]>`
    SELECT meta->>'genKey' AS k, meta->>'winKey' AS w, id, status::text AS status,
           (meta->'pregen'->>'assignedKey') IS NOT NULL AS linked
    FROM certificates WHERE meta->>'genKey' = ANY(${genKeys}) OR meta->>'winKey' = ANY(${genKeys})` : [];
  const done = new Map<string, (typeof existing)[number]>();
  for (const e of existing) {
    if (e.w && genKeys.includes(e.w)) done.set(e.w, e);
    if (genKeys.includes(e.k) && !done.has(e.k)) done.set(e.k, e);
  }
  const todo = opts.rows.filter((_, i) => !done.has(genKeys[i]));
  const toRefresh = opts.refresh
    ? opts.rows.flatMap((r, i) => {
        const e = done.get(genKeys[i]);
        // Revoked certificates stay as they were.
        if (!e || e.status === "REVOKED") return [];
        // A pre-event blank a winner is tied to keeps the winner: only its
        // event / competition wording follows the generator ("slot").
        const mode = !e.linked ? "full" as const : r.status === "DRAFT" ? "slot" as const : "winner" as const;
        return [{ id: e.id, r, mode }];
      })
    : [];
  const now = new Date();
  // Online events (scope ONLINE_*) are flagged on the certificate itself, so the
  // portals can mark them without depending on the event row later.
  const eventIds = [...new Set(opts.rows.map(r => r.eventId).filter((x): x is string => !!x))];
  const onlineEvents = new Set((await db.event.findMany({
    where: { id: { in: eventIds } }, select: { id: true, scope: true },
  })).filter(e => String(e.scope).startsWith("ONLINE")).map(e => e.id));
  const metaOf = (r: Recipient) => ({
    genKey: `${template.id}:${r.key}`, jobId: opts.jobId, distLevel,
    online: !!r.eventId && onlineEvents.has(r.eventId),
    ...r.extraMeta,
  }) as Prisma.InputJsonValue;

  await db.$transaction(async (tx) => {
    for (const r of todo) {
      const serialNumber = await allocateSerial(tx, template.season, template.targetType as CertTargetType);
      await tx.certificate.create({
        data: {
          seasonId: template.seasonId, templateVersionId: template.currentVersionId!,
          serialNumber, uniqueCode: newUniqueCode(), status: r.status ?? "READY", issuedAt: now,
          ...snapshotOf(r),
          meta: metaOf(r),
          createdBy: opts.createdBy,
        },
      });
    }
    for (const { id, r, mode } of toRefresh)
      await tx.certificate.update({
        where: { id },
        // A pre-printed blank tied to a winner keeps its slot meta, serial and winner.
        data: mode === "full" ? { ...snapshotOf(r), meta: metaOf(r) }
          : mode === "winner" ? snapshotOf(r)
          : { eventName: r.eventName, competitionName: r.competitionName, competitionCode: r.competitionCode },
      });
  }, { timeout: 120_000 });

  return {
    created: todo.length, updated: toRefresh.length,
    skipped: opts.rows.length - todo.length - toRefresh.length,
  };
}
