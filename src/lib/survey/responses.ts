import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import type { RecipientType, SurveyChannel } from "./shared";
import type { ResponseFilter } from "./stats";

// Individual responses, for the Feedback page and its CSV. Anonymous responses
// have no recipient, so there is no name to show by construction.

export function parseResponseFilter(p: URLSearchParams): ResponseFilter {
  const type = p.get("type"), channel = p.get("channel");
  return {
    respondentType: type === "MANAGER" || type === "PARTICIPANT" ? (type as RecipientType) : null,
    channel: channel && ["EMAIL", "MANAGER_PORTAL", "PARTICIPANT_PORTAL"].includes(channel) ? (channel as SurveyChannel) : null,
  };
}

export const responseWhere = (surveyId: string, f: ResponseFilter, q = ""): Prisma.SurveyResponseWhereInput => ({
  surveyId,
  ...(f.respondentType ? { respondentType: f.respondentType } : {}),
  ...(f.channel ? { channel: f.channel } : {}),
  ...(q ? { recipient: { name: { contains: q, mode: "insensitive" } } } : {}),
});

const responseSelect = {
  id: true, respondentType: true, channel: true, submittedAt: true,
  recipient: { select: { name: true, recipientType: true, recipientId: true } },
  // Chosen options are loaded separately (see responsePage): nested under
  // answers, Prisma matches them on the (responseId, questionId) pair, and a
  // few thousand pairs in one IN list overflow Postgres's stack.
  answers: { select: { questionId: true, number: true, text: true } },
} satisfies Prisma.SurveyResponseSelect;

export type ResponseRow = {
  id: string; name: string | null; contingent: string | null; respondentType: string; channel: string; submittedAt: string;
  answers: Record<string, { number: number | null; text: string | null; optionIds: string[] }>;
};

/** One page of responses, newest first (by id for anonymous ones, whose day-precision dates say nothing). */
export async function responsePage(where: Prisma.SurveyResponseWhereInput, anonymous: boolean, page: { take: number; skip: number }): Promise<ResponseRow[]> {
  const rows = await db.surveyResponse.findMany({
    where, select: responseSelect,
    orderBy: anonymous ? [{ id: "asc" }] : [{ submittedAt: "desc" }, { id: "asc" }],
    ...page,
  });
  const chosen = new Map<string, string[]>();
  for (const o of rows.length === 0 ? [] : await db.surveyAnswerOption.findMany({
    where: { responseId: { in: rows.map((r) => r.id) } }, select: { responseId: true, questionId: true, optionId: true },
  })) {
    const k = `${o.responseId}:${o.questionId}`;
    chosen.set(k, [...(chosen.get(k) ?? []), o.optionId]);
  }
  const ids = (t: string) => rows.flatMap((r) => (r.recipient?.recipientType === t ? [r.recipient.recipientId] : []));
  const [participants, managers] = await Promise.all([
    db.participant.findMany({ where: { id: { in: ids("PARTICIPANT") } }, select: { id: true, contingent: { select: { name: true } } } }),
    db.contingentManager.findMany({
      where: { managerId: { in: ids("MANAGER") }, status: "ACTIVE" },
      select: { managerId: true, contingent: { select: { name: true } } }, orderBy: { createdAt: "asc" },
    }),
  ]);
  const cont = new Map<string, string>(participants.map((p) => [p.id, p.contingent.name]));
  for (const m of managers) cont.set(m.managerId, cont.has(m.managerId) ? `${cont.get(m.managerId)}; ${m.contingent.name}` : m.contingent.name);
  return rows.map((r) => ({
    id: r.id, name: r.recipient?.name ?? null, contingent: r.recipient ? cont.get(r.recipient.recipientId) ?? null : null,
    respondentType: r.respondentType, channel: r.channel, submittedAt: r.submittedAt.toISOString(),
    answers: Object.fromEntries(r.answers.map((a) => [a.questionId, { number: a.number, text: a.text, optionIds: chosen.get(`${r.id}:${a.questionId}`) ?? [] }])),
  }));
}
