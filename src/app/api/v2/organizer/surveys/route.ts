import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { displayStatus, replaceQuestions, requireSurveyAdmin, surveyColumns } from "@/lib/survey/server";
import { parseSurveyInput } from "@/lib/survey/shared";

export async function GET() {
  if (!(await requireSurveyAdmin())) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const rows = await db.survey.findMany({
    orderBy: { createdAt: "desc" },
    take: 500,
    select: {
      id: true, title: true, type: true, status: true, anonymous: true, channelEmail: true, channelManager: true,
      channelParticipant: true, closesAt: true, publishedAt: true, createdAt: true, createdByName: true,
      _count: { select: { questions: true, responses: true } },
    },
  });
  return NextResponse.json({
    surveys: rows.map(({ _count, ...s }) => ({
      ...s, status: displayStatus(s), questions: _count.questions, responses: _count.responses,
    })),
  });
}

export async function POST(req: NextRequest) {
  const user = await requireSurveyAdmin();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const parsed = parseSurveyInput(await req.json().catch(() => null));
  if ("error" in parsed) return NextResponse.json({ error: parsed.error }, { status: 400 });
  const id = await db.$transaction(async (tx) => {
    const s = await tx.survey.create({
      data: { ...surveyColumns(parsed.data), createdById: user.id, createdByName: user.name },
      select: { id: true },
    });
    await replaceQuestions(tx, s.id, parsed.data.questions, new Set());
    return s.id;
  });
  return NextResponse.json({ id });
}
