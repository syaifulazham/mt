import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import type { RecipientType } from "./shared";

// Who a survey is for. Everything here stays in SQL: ~174k participants and
// ~10k managers are never loaded into memory.
//
// A survey's stateIds / eventIds narrow every channel; empty means everyone.
// State = the contingent's own, else its school's, else its institution's.
// Event = a participant with a team entered in it / a manager whose contingent has one.

export type Scope = { stateIds: string[]; eventIds: string[] };

const list = (ids: string[]) => Prisma.sql`ARRAY[${Prisma.join(ids)}]::text[]`;

const contingentInStates = (contingentId: Prisma.Sql, stateIds: string[]) => Prisma.sql`EXISTS (
  SELECT 1 FROM contingents c
  LEFT JOIN schools s ON s.id = c."schoolId"
  LEFT JOIN higher_institutions h ON h.id = c."higherInstitutionId"
  WHERE c.id = ${contingentId} AND COALESCE(c."stateId", s."stateId", h."stateId") = ANY(${list(stateIds)}))`;

/** Conditions on `m` (manager_profiles). */
function managerWhere(scopes: Scope[]): Prisma.Sql {
  const parts: Prisma.Sql[] = [Prisma.sql`m."deletedAt" IS NULL`];
  for (const s of scopes) {
    if (!s.stateIds.length && !s.eventIds.length) continue;
    parts.push(Prisma.sql`EXISTS (
      SELECT 1 FROM contingent_managers cm
      WHERE cm."managerId" = m.id AND cm.status = 'ACTIVE'
      ${s.stateIds.length ? Prisma.sql`AND ${contingentInStates(Prisma.sql`cm."contingentId"`, s.stateIds)}` : Prisma.empty}
      ${s.eventIds.length ? Prisma.sql`AND cm."contingentId" IN (
        SELECT t."contingentId" FROM team_events te JOIN teams t ON t.id = te."teamId"
        WHERE te."eventId" = ANY(${list(s.eventIds)}))` : Prisma.empty})`);
  }
  return Prisma.join(parts, " AND ");
}

/** Conditions on `p` (contestants). */
function participantWhere(scopes: Scope[]): Prisma.Sql {
  const parts: Prisma.Sql[] = [Prisma.sql`p.status = 'ACTIVE'`];
  for (const s of scopes) {
    if (s.stateIds.length) parts.push(contingentInStates(Prisma.sql`p."contingentId"`, s.stateIds));
    if (s.eventIds.length)
      parts.push(Prisma.sql`p.id IN (
        SELECT tm."contestantId" FROM team_events te JOIN team_members tm ON tm."teamId" = te."teamId"
        WHERE te."eventId" = ANY(${list(s.eventIds)}))`);
  }
  return Prisma.join(parts, " AND ");
}

export async function inAudience(type: RecipientType, personId: string, scope: Scope): Promise<boolean> {
  const rows = type === "MANAGER"
    ? await db.$queryRaw<unknown[]>`SELECT 1 FROM manager_profiles m WHERE m.id = ${personId} AND ${managerWhere([scope])}`
    : await db.$queryRaw<unknown[]>`SELECT 1 FROM contestants p WHERE p.id = ${personId} AND ${participantWhere([scope])}`;
  return rows.length > 0;
}

// ── Email audience ───────────────────────────────────────────────────────────

export type EmailSelection = Scope & { managers: boolean; participants: boolean };

export function parseEmailSelection(body: unknown): EmailSelection {
  const b = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  const ids = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && !!x).slice(0, 500) : []);
  return { managers: b.managers === true, participants: b.participants === true, stateIds: ids(b.stateIds), eventIds: ids(b.eventIds) };
}

// The addresses isValidEmail (src/lib/email.ts) accepts, restricted to ASCII: one
// bad address makes the provider reject the whole batch it is in.
const VALID_EMAIL = "^[A-Za-z0-9._%+'-]{1,64}@([A-Za-z0-9]([A-Za-z0-9-]*[A-Za-z0-9])?[.])+[A-Za-z]{2,}$";

/** People matching the selection, one row per person, with a normalised address. */
function peopleSql(survey: Scope, sel: EmailSelection): Prisma.Sql {
  const scopes = [survey, { stateIds: sel.stateIds, eventIds: sel.eventIds }];
  const parts: Prisma.Sql[] = [];
  if (sel.managers)
    parts.push(Prisma.sql`SELECT 'MANAGER' AS type, 0 AS prio, m.id, m.name, lower(btrim(m.email)) AS email
      FROM manager_profiles m WHERE ${managerWhere(scopes)}`);
  if (sel.participants)
    parts.push(Prisma.sql`SELECT 'PARTICIPANT' AS type, 1 AS prio, p.id, p.name, lower(btrim(normalize(p.email, NFKC))) AS email
      FROM contestants p WHERE ${participantWhere(scopes)}`);
  return Prisma.join(parts, " UNION ALL ");
}

/**
 * New, unanswered, deliverable people — one per address, a manager before a participant.
 * MATERIALIZED keeps the address regex (which the planner thinks matches almost
 * nobody) from turning the event filter into a nested loop: 13 s → well under 1 s.
 */
const newInviteesSql = (surveyId: string, survey: Scope, sel: EmailSelection) => Prisma.sql`
  WITH x AS MATERIALIZED (${peopleSql(survey, sel)})
  SELECT DISTINCT ON (x.email) x.type, x.id, x.name, x.email
  FROM x
  WHERE x.email ~ ${VALID_EMAIL} AND length(x.email) <= 254
    AND NOT EXISTS (SELECT 1 FROM survey_recipients r WHERE r."surveyId" = ${surveyId} AND r.email = x.email)
    AND NOT EXISTS (SELECT 1 FROM survey_recipients r
      WHERE r."surveyId" = ${surveyId} AND r."recipientType" = x.type AND r."recipientId" = x.id)
  ORDER BY x.email, x.prio, x.id`;

export type EmailPreview = {
  people: number; managers: number; participants: number;
  noEmail: number; toAdd: number; addManagers: number; addParticipants: number;
};

export async function previewEmail(surveyId: string, survey: Scope, sel: EmailSelection): Promise<EmailPreview> {
  const zero = { people: 0, managers: 0, participants: 0, noEmail: 0, toAdd: 0, addManagers: 0, addParticipants: 0 };
  if (!sel.managers && !sel.participants) return zero;
  const [a, b] = await Promise.all([
    db.$queryRaw<{ managers: number; participants: number; noEmail: number }[]>`
      WITH x AS MATERIALIZED (${peopleSql(survey, sel)})
      SELECT count(*) FILTER (WHERE x.type = 'MANAGER')::int AS managers,
             count(*) FILTER (WHERE x.type = 'PARTICIPANT')::int AS participants,
             count(*) FILTER (WHERE x.email IS NULL OR x.email !~ ${VALID_EMAIL} OR length(x.email) > 254)::int AS "noEmail"
      FROM x`,
    db.$queryRaw<{ addManagers: number; addParticipants: number }[]>`
      SELECT count(*) FILTER (WHERE n.type = 'MANAGER')::int AS "addManagers",
             count(*) FILTER (WHERE n.type = 'PARTICIPANT')::int AS "addParticipants"
      FROM (${newInviteesSql(surveyId, survey, sel)}) n`,
  ]);
  return {
    ...a[0], ...b[0],
    people: a[0].managers + a[0].participants,
    toAdd: b[0].addManagers + b[0].addParticipants,
  };
}

/** Queue invitations for the selection; returns how many were added. Sends nothing. */
export const queueInvitations = (tx: Prisma.TransactionClient, surveyId: string, survey: Scope, sel: EmailSelection): Promise<number> =>
  tx.$executeRaw`
    INSERT INTO survey_recipients (id, "surveyId", "recipientType", "recipientId", name, email, token, "emailStatus")
    SELECT gen_random_uuid()::text, ${surveyId}, n.type, n.id, n.name, n.email,
           replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''), 'PENDING'
    FROM (${newInviteesSql(surveyId, survey, sel)}) n
    ON CONFLICT DO NOTHING`;
