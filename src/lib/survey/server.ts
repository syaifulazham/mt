import { randomUUID } from "crypto";
import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { requireOrganizerRole } from "@/lib/auth/session";
import type { QuestionDef, QuestionType, SurveyInput, SurveyStatus, SurveyType } from "./shared";

/** Surveys can email people, so they follow the Email menu: admins only. */
export const requireSurveyAdmin = () => requireOrganizerRole("SUPER_ADMIN", "ADMIN");

type Tx = Prisma.TransactionClient | typeof db;

const questionInclude = {
  questions: { orderBy: { sortOrder: "asc" }, include: { options: { orderBy: { sortOrder: "asc" } } } },
} satisfies Prisma.SurveyInclude;

export type SurveyRow = Prisma.SurveyGetPayload<{ include: typeof questionInclude }>;

export const loadSurvey = (id: string, tx: Tx = db): Promise<SurveyRow | null> =>
  tx.survey.findUnique({ where: { id }, include: questionInclude });

export function questionDefs(s: SurveyRow): QuestionDef[] {
  return s.questions.map((q) => ({
    id: q.id, type: q.type as QuestionType, text: q.text, helpText: q.helpText, required: q.required, weighted: q.weighted,
    minSelect: q.minSelect, maxSelect: q.maxSelect, minValue: q.minValue, maxValue: q.maxValue, step: q.step,
    minLabel: q.minLabel, maxLabel: q.maxLabel, sliderButtons: q.sliderButtons,
    options: q.options.map((o) => ({ id: o.id, label: o.label, weight: o.weight })),
  }));
}

export function toInput(s: SurveyRow): SurveyInput {
  return {
    title: s.title, description: s.description, type: s.type as SurveyType, anonymous: s.anonymous,
    channelEmail: s.channelEmail, channelManager: s.channelManager, channelParticipant: s.channelParticipant,
    managerCertGate: s.managerCertGate, participantCertGate: s.participantCertGate,
    stateIds: s.stateIds, eventIds: s.eventIds, closesAt: s.closesAt?.toISOString() ?? null,
    questions: questionDefs(s),
  };
}

export const isOpen = (s: { status: string; closesAt: Date | null }) =>
  s.status === "PUBLISHED" && (!s.closesAt || s.closesAt > new Date());

/** The status shown to organizers: a published survey past its date reads as closed. */
export const displayStatus = (s: { status: string; closesAt: Date | null }): SurveyStatus =>
  s.status === "PUBLISHED" && !isOpen(s) ? "CLOSED" : (s.status as SurveyStatus);

/** Serialises edits (exclusive) against submissions (shared) of one survey. */
export const lockSurvey = (tx: Prisma.TransactionClient, id: string, mode: "UPDATE" | "SHARE") =>
  mode === "UPDATE"
    ? tx.$queryRaw`SELECT id FROM surveys WHERE id = ${id} FOR UPDATE`
    : tx.$queryRaw`SELECT id FROM surveys WHERE id = ${id} FOR SHARE`;

/** Survey columns from composer input (questions are written separately). */
export const surveyColumns = (d: SurveyInput) => ({
  title: d.title, description: d.description, type: d.type, anonymous: d.anonymous,
  channelEmail: d.channelEmail, channelManager: d.channelManager, channelParticipant: d.channelParticipant,
  managerCertGate: d.managerCertGate, participantCertGate: d.participantCertGate,
  stateIds: d.stateIds, eventIds: d.eventIds, closesAt: d.closesAt ? new Date(d.closesAt) : null,
});

/**
 * Replace every question of a survey that has NO responses (the caller holds the
 * lock and has checked). Ids already belonging to the survey are kept so that a
 * form someone has open stays valid when only wording changed.
 */
export async function replaceQuestions(tx: Prisma.TransactionClient, surveyId: string, questions: QuestionDef[], keep: Set<string>) {
  await tx.surveyQuestion.deleteMany({ where: { surveyId } });
  const used = new Set<string>();
  const idFor = (id: string) => {
    const ok = keep.has(id) && !used.has(id);
    const out = ok ? id : randomUUID();
    used.add(out);
    return out;
  };
  const rows = questions.map((q, i) => ({ q, id: idFor(q.id), sortOrder: i }));
  await tx.surveyQuestion.createMany({
    data: rows.map(({ q, id, sortOrder }) => ({
      id, surveyId, sortOrder, type: q.type, text: q.text, helpText: q.helpText, required: q.required, weighted: q.weighted,
      minSelect: q.minSelect, maxSelect: q.maxSelect, minValue: q.minValue, maxValue: q.maxValue, step: q.step,
      minLabel: q.minLabel, maxLabel: q.maxLabel, sliderButtons: q.sliderButtons,
    })),
  });
  await tx.surveyOption.createMany({
    data: rows.flatMap(({ q, id }) =>
      q.options.map((o, i) => ({ id: idFor(o.id), questionId: id, sortOrder: i, label: o.label, weight: o.weight }))),
  });
}

/** Wording-only update, for a survey that already has responses. */
export async function updateWording(tx: Prisma.TransactionClient, before: QuestionDef[], after: QuestionDef[]) {
  for (let i = 0; i < before.length; i++) {
    const a = before[i], b = after[i];
    if (a.text !== b.text || a.helpText !== b.helpText || a.minLabel !== b.minLabel || a.maxLabel !== b.maxLabel || a.sliderButtons !== b.sliderButtons)
      await tx.surveyQuestion.update({
        where: { id: a.id },
        data: { text: b.text, helpText: b.helpText, minLabel: b.minLabel, maxLabel: b.maxLabel, sliderButtons: b.sliderButtons },
      });
    for (let j = 0; j < a.options.length; j++)
      if (a.options[j].label !== b.options[j].label)
        await tx.surveyOption.update({ where: { id: a.options[j].id }, data: { label: b.options[j].label } });
  }
}
