import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { displayStatus, loadSurvey, lockSurvey, requireSurveyAdmin, toInput } from "@/lib/survey/server";
import { publishProblems } from "@/lib/survey/shared";

// POST { action: "publish" | "close" }. Publishing a closed survey reopens it.
// Publishing shows it in the chosen portals; it never sends email.
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  if (!(await requireSurveyAdmin())) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { id } = await params;
  const { action } = ((await req.json().catch(() => null)) ?? {}) as { action?: string };
  if (action !== "publish" && action !== "close") return NextResponse.json({ error: "Unknown action." }, { status: 400 });

  const result = await db.$transaction(async (tx) => {
    await lockSurvey(tx, id, "UPDATE");
    const s = await loadSurvey(id, tx);
    if (!s) return { status: 404, body: { error: "Survey not found." } };
    if (action === "close") {
      if (s.status !== "PUBLISHED") return { status: 409, body: { error: "Only a published survey can be closed." } };
      await tx.survey.update({ where: { id }, data: { status: "CLOSED", closedAt: new Date() } });
      return { status: 200, body: { status: "CLOSED" } };
    }
    const problems = publishProblems(toInput(s));
    if (s.closesAt && s.closesAt <= new Date()) problems.push("The closing date has passed — change or clear it first.");
    if (problems.length) return { status: 400, body: { error: problems.join(" "), problems } };
    const u = await tx.survey.update({
      where: { id },
      data: { status: "PUBLISHED", closedAt: null, publishedAt: s.publishedAt ?? new Date() },
    });
    return { status: 200, body: { status: displayStatus(u) } };
  });
  return NextResponse.json(result.body, { status: result.status });
}
