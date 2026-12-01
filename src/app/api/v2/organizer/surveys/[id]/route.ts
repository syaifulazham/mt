import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import {
  displayStatus, loadSurvey, lockSurvey, replaceQuestions, requireSurveyAdmin, surveyColumns, toInput, updateWording,
} from "@/lib/survey/server";
import { parseSurveyInput, publishProblems, structuralChange } from "@/lib/survey/shared";

type Ctx = { params: Promise<{ id: string }> };
const unauthorized = () => NextResponse.json({ error: "Unauthorized" }, { status: 401 });
const notFound = () => NextResponse.json({ error: "Survey not found." }, { status: 404 });

export async function GET(_: NextRequest, { params }: Ctx) {
  if (!(await requireSurveyAdmin())) return unauthorized();
  const { id } = await params;
  const [s, responses] = await Promise.all([loadSurvey(id), db.surveyResponse.count({ where: { surveyId: id } })]);
  if (!s) return notFound();
  return NextResponse.json({ id: s.id, status: displayStatus(s), responses, survey: toInput(s) });
}

export async function PUT(req: NextRequest, { params }: Ctx) {
  if (!(await requireSurveyAdmin())) return unauthorized();
  const { id } = await params;
  const parsed = parseSurveyInput(await req.json().catch(() => null));
  if ("error" in parsed) return NextResponse.json({ error: parsed.error }, { status: 400 });
  const data = parsed.data;

  const fail = await db.$transaction(async (tx): Promise<{ status: number; error: string } | null> => {
    await lockSurvey(tx, id, "UPDATE"); // no submission can land between the check and the write
    const s = await loadSurvey(id, tx);
    if (!s) return { status: 404, error: "Survey not found." };
    if (s.status === "PUBLISHED") {
      const problems = publishProblems(data);
      if (problems.length) return { status: 400, error: problems.join(" ") };
    }
    const before = toInput(s);
    if (await tx.surveyResponse.count({ where: { surveyId: id } })) {
      const why = structuralChange(before, data);
      if (why) return { status: 409, error: why };
      await updateWording(tx, before.questions, data.questions);
    } else {
      const keep = new Set(before.questions.flatMap((q) => [q.id, ...q.options.map((o) => o.id)]));
      await replaceQuestions(tx, id, data.questions, keep);
    }
    await tx.survey.update({ where: { id }, data: surveyColumns(data) });
    return null;
  }, { timeout: 20_000, maxWait: 10_000 });
  if (fail) return NextResponse.json({ error: fail.error }, { status: fail.status });

  const s = await loadSurvey(id);
  return s ? NextResponse.json({ id, status: displayStatus(s), survey: toInput(s) }) : notFound();
}

// Removes the survey with its invitations and answers. An open survey must be
// closed first, and the caller states how many responses it is discarding.
export async function DELETE(req: NextRequest, { params }: Ctx) {
  if (!(await requireSurveyAdmin())) return unauthorized();
  const { id } = await params;
  const expected = Number(new URL(req.url).searchParams.get("responses"));
  const fail = await db.$transaction(async (tx): Promise<{ status: number; error: string } | null> => {
    await lockSurvey(tx, id, "UPDATE");
    const s = await tx.survey.findUnique({ where: { id } });
    if (!s) return { status: 404, error: "Survey not found." };
    if (displayStatus(s) === "PUBLISHED") return { status: 409, error: "Close the survey before deleting it." };
    const n = await tx.surveyResponse.count({ where: { surveyId: id } });
    if (n !== expected) return { status: 409, error: `This survey now has ${n} response(s). Reload and try again.` };
    // Answers first: their links to questions and options do not cascade, so a
    // question can never be deleted from under an answer.
    await tx.surveyResponse.deleteMany({ where: { surveyId: id } });
    await tx.survey.delete({ where: { id } });
    return null;
  }, { timeout: 60_000 });
  if (fail) return NextResponse.json({ error: fail.error }, { status: fail.status });
  return NextResponse.json({ ok: true });
}
