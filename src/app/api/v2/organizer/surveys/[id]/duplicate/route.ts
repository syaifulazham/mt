import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { loadSurvey, replaceQuestions, requireSurveyAdmin, surveyColumns, toInput } from "@/lib/survey/server";

// A draft copy (questions and settings, no responses or invitations) — the way to
// change the questions of a survey that has already been answered.
export async function POST(_: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireSurveyAdmin();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { id } = await params;
  const s = await loadSurvey(id);
  if (!s) return NextResponse.json({ error: "Survey not found." }, { status: 404 });
  const input = { ...toInput(s), title: `${s.title} (copy)`.slice(0, 200), closesAt: null };
  const copyId = await db.$transaction(async (tx) => {
    const c = await tx.survey.create({
      data: {
        ...surveyColumns(input), emailSubject: s.emailSubject, emailMessage: s.emailMessage,
        createdById: user.id, createdByName: user.name,
      },
      select: { id: true },
    });
    await replaceQuestions(tx, c.id, input.questions, new Set());
    return c.id;
  });
  return NextResponse.json({ id: copyId });
}
