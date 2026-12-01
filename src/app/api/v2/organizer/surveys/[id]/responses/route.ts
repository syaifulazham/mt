import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requireSurveyAdmin } from "@/lib/survey/server";
import { parseResponseFilter, responsePage, responseWhere } from "@/lib/survey/responses";

const PAGE = 25;

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  if (!(await requireSurveyAdmin())) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { id } = await params;
  const s = await db.survey.findUnique({ where: { id }, select: { anonymous: true } });
  if (!s) return NextResponse.json({ error: "Survey not found." }, { status: 404 });
  const p = new URL(req.url).searchParams;
  const page = Math.max(1, Math.floor(Number(p.get("page"))) || 1);
  const where = responseWhere(id, parseResponseFilter(p), s.anonymous ? "" : (p.get("q") ?? "").trim().slice(0, 100));
  const [total, rows] = await Promise.all([
    db.surveyResponse.count({ where }),
    responsePage(where, s.anonymous, { take: PAGE, skip: (page - 1) * PAGE }),
  ]);
  return NextResponse.json({ rows, total, page, pageSize: PAGE });
}
