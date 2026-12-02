import { randomUUID } from "crypto";
import { cache } from "react";
import { db } from "@/lib/db";
import { inAudience } from "./audience";
import { isOpen, loadSurvey, lockSurvey, questionDefs, type SurveyRow } from "./server";
import { pollTotals } from "./stats";
import {
  validateAnswers, type AnswerError, type PublicQuestion, type RecipientType, type RespondentView, type SurveyChannel, type SurveyType,
} from "./shared";

export type Respondent = { type: RecipientType; id: string; name: string | null };

const PORTAL: Record<RecipientType, SurveyChannel> = { MANAGER: "MANAGER_PORTAL", PARTICIPANT: "PARTICIPANT_PORTAL" };
const channelOn = (s: { channelEmail: boolean; channelManager: boolean; channelParticipant: boolean }, c: SurveyChannel) =>
  c === "EMAIL" ? s.channelEmail : c === "MANAGER_PORTAL" ? s.channelManager : s.channelParticipant;

const publicQuestions = (s: SurveyRow): PublicQuestion[] =>
  questionDefs(s).map((q) => ({
    id: q.id, type: q.type, text: q.text, helpText: q.helpText, required: q.required,
    minSelect: q.minSelect, maxSelect: q.maxSelect, minValue: q.minValue, maxValue: q.maxValue, step: q.step,
    minLabel: q.minLabel, maxLabel: q.maxLabel, sliderButtons: q.sliderButtons,
    options: q.options.map((o) => ({ id: o.id, label: o.label })),
  }));

async function view(s: SurveyRow, responded: boolean): Promise<RespondentView> {
  return {
    id: s.id, title: s.title, description: s.description, type: s.type as SurveyType, anonymous: s.anonymous,
    closesAt: s.closesAt?.toISOString() ?? null, open: isOpen(s), responded,
    questions: publicQuestions(s),
    totals: s.type === "POLL" && responded ? await pollTotals(s.id) : null,
  };
}

const hasResponded = async (surveyId: string, who: Respondent) =>
  (await db.surveyRecipient.findUnique({
    where: { surveyId_recipientType_recipientId: { surveyId, recipientType: who.type, recipientId: who.id } },
    select: { responded: true },
  }))?.responded ?? false;

// ── Portals ──────────────────────────────────────────────────────────────────

export type PortalSurvey = {
  id: string; title: string; description: string | null; type: SurveyType; closesAt: string | null;
  questions: number; open: boolean; responded: boolean;
};

/** Surveys this person sees in their portal: open ones for them, plus any they have answered. */
export const portalSurveys = (who: Pick<Respondent, "type" | "id">) => portalSurveysOf(who.type, who.id);

// Once per request: the layout, the dashboard banner and the list all ask.
const portalSurveysOf = cache(async (type: RecipientType, id: string): Promise<PortalSurvey[]> => {
  const who = { type, id };
  const rows = await db.survey.findMany({
    where: {
      status: { in: ["PUBLISHED", "CLOSED"] },
      ...(who.type === "MANAGER" ? { channelManager: true } : { channelParticipant: true }),
    },
    select: {
      id: true, title: true, description: true, type: true, status: true, closesAt: true, stateIds: true, eventIds: true,
      _count: { select: { questions: true } },
      recipients: { where: { recipientType: who.type, recipientId: who.id, responded: true }, select: { id: true } },
    },
    orderBy: { publishedAt: "desc" },
    take: 100,
  });
  const visible = await Promise.all(rows.map(async (s) => {
    const responded = s.recipients.length > 0;
    return responded || (isOpen(s) && (await inAudience(who.type, who.id, s)));
  }));
  return rows.filter((_, i) => visible[i]).map((s) => ({
    id: s.id, title: s.title, description: s.description, type: s.type as SurveyType, closesAt: s.closesAt?.toISOString() ?? null,
    questions: s._count.questions, open: isOpen(s), responded: s.recipients.length > 0,
  }));
});

export async function portalSurvey(surveyId: string, who: Respondent): Promise<RespondentView | null> {
  const s = await loadSurvey(surveyId);
  if (!s || s.status === "DRAFT" || !channelOn(s, PORTAL[who.type])) return null;
  const responded = await hasResponded(surveyId, who);
  if (!responded && !(await inAudience(who.type, who.id, s))) return null;
  return view(s, responded);
}

// ── Email link ───────────────────────────────────────────────────────────────

export const isToken = (t: string) => /^[0-9a-f]{64}$/.test(t);

async function byToken(token: string) {
  if (!isToken(token)) return null;
  return db.surveyRecipient.findUnique({
    where: { token },
    select: { surveyId: true, recipientType: true, recipientId: true, name: true, responded: true },
  });
}

export async function emailSurvey(token: string): Promise<{ view: RespondentView; name: string | null } | null> {
  const r = await byToken(token);
  if (!r) return null;
  const s = await loadSurvey(r.surveyId);
  if (!s || s.status === "DRAFT" || !s.channelEmail) return null;
  return { view: await view(s, r.responded), name: r.name };
}

// ── Submitting ───────────────────────────────────────────────────────────────

export type SubmitResult =
  | { ok: true; view: RespondentView }
  | { ok: false; status: number; error: "NOT_FOUND" | "CLOSED" | "ALREADY_RESPONDED" | "INVALID"; errors?: AnswerError[] };

export const submitPortal = (surveyId: string, who: Respondent, answers: unknown) =>
  submit(surveyId, who, PORTAL[who.type], answers);

export async function submitEmail(token: string, answers: unknown): Promise<SubmitResult> {
  const r = await byToken(token);
  if (!r) return { ok: false, status: 404, error: "NOT_FOUND" };
  return submit(r.surveyId, { type: r.recipientType as RecipientType, id: r.recipientId, name: r.name }, "EMAIL", answers);
}

async function submit(surveyId: string, who: Respondent, channel: SurveyChannel, input: unknown): Promise<SubmitResult> {
  // A person invited by email was in the audience when invited; portals check now.
  if (channel !== "EMAIL") {
    const scope = await db.survey.findUnique({ where: { id: surveyId }, select: { stateIds: true, eventIds: true } });
    if (!scope || !(await inAudience(who.type, who.id, scope))) return { ok: false, status: 404, error: "NOT_FOUND" };
  }

  const failed = await db.$transaction(async (tx): Promise<Extract<SubmitResult, { ok: false }> | null> => {
    await lockSurvey(tx, surveyId, "SHARE"); // holds off edits, close and delete until answers are in
    const s = await loadSurvey(surveyId, tx);
    if (!s || s.status === "DRAFT" || !channelOn(s, channel)) return { ok: false, status: 404, error: "NOT_FOUND" };
    if (!isOpen(s)) return { ok: false, status: 409, error: "CLOSED" };

    const { answers, errors } = validateAnswers(questionDefs(s), input);
    if (errors.length) return { ok: false, status: 400, error: "INVALID", errors };

    await tx.$executeRaw`
      INSERT INTO survey_recipients (id, "surveyId", "recipientType", "recipientId", name)
      VALUES (${randomUUID()}, ${surveyId}, ${who.type}, ${who.id}, ${s.anonymous ? null : who.name})
      ON CONFLICT ("surveyId", "recipientType", "recipientId") DO NOTHING`;
    // Only one request can flip this; the loser sees no row.
    const claimed = await tx.$queryRaw<{ id: string }[]>`
      UPDATE survey_recipients SET responded = true
      WHERE "surveyId" = ${surveyId} AND "recipientType" = ${who.type} AND "recipientId" = ${who.id} AND NOT responded
      RETURNING id`;
    if (!claimed.length) return { ok: false, status: 409, error: "ALREADY_RESPONDED" };

    const id = randomUUID();
    const now = new Date();
    await tx.surveyResponse.create({
      data: {
        id, surveyId, respondentType: who.type, channel,
        recipientId: s.anonymous ? null : claimed[0].id,
        submittedAt: s.anonymous ? new Date(Math.floor(now.getTime() / 86_400_000) * 86_400_000) : now,
      },
    });
    await tx.surveyAnswer.createMany({ data: answers.map((a) => ({ responseId: id, questionId: a.questionId, number: a.number, text: a.text })) });
    await tx.surveyAnswerOption.createMany({
      data: answers.flatMap((a) => a.optionIds.map((optionId) => ({ responseId: id, questionId: a.questionId, optionId }))),
    });
    return null;
  }, { timeout: 15_000, maxWait: 10_000 });
  if (failed) return failed;

  const s = await loadSurvey(surveyId);
  if (!s) return { ok: false, status: 404, error: "NOT_FOUND" };
  return { ok: true, view: await view(s, true) };
}
