import { NextRequest, NextResponse } from "next/server";
import { submitPortal } from "@/lib/survey/respond";
import { participantRespondent } from "@/lib/survey/respondent-session";

// POST { answers } — submit a survey from the participant portal (once per participant).
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const who = await participantRespondent();
  if (!who) return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });
  const { id } = await params;
  const body = (await req.json().catch(() => null)) as { answers?: unknown } | null;
  const r = await submitPortal(id, who, body?.answers);
  if (r.ok) return NextResponse.json({ survey: r.view });
  return NextResponse.json({ error: r.error, errors: r.errors }, { status: r.status });
}
