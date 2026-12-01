import { NextRequest, NextResponse } from "next/server";
import { displayStatus, loadSurvey, questionDefs, requireSurveyAdmin } from "@/lib/survey/server";
import { emailProgress, questionStats, responseBreakdown } from "@/lib/survey/stats";
import { parseResponseFilter } from "@/lib/survey/responses";

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  if (!(await requireSurveyAdmin())) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { id } = await params;
  const s = await loadSurvey(id);
  if (!s) return NextResponse.json({ error: "Survey not found." }, { status: 404 });
  const questions = questionDefs(s);
  const filter = parseResponseFilter(new URL(req.url).searchParams);
  const [stats, breakdown, email] = await Promise.all([
    questionStats(id, questions, filter), responseBreakdown(id), emailProgress(id),
  ]);
  return NextResponse.json({
    survey: { id, title: s.title, type: s.type, status: displayStatus(s), anonymous: s.anonymous },
    questions, stats, email,
    breakdown: breakdown.map((b) => ({ respondentType: b.respondentType, channel: b.channel, count: b._count._all })),
  });
}
