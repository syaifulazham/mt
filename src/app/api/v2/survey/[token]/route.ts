import { NextRequest, NextResponse } from "next/server";
import { submitEmail } from "@/lib/survey/respond";

// POST { answers } — submit a survey from an emailed link. The token is the
// credential; it identifies one recipient and works once.
export async function POST(req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const body = (await req.json().catch(() => null)) as { answers?: unknown } | null;
  const r = await submitEmail(token, body?.answers);
  if (r.ok) return NextResponse.json({ survey: r.view });
  return NextResponse.json({ error: r.error, errors: r.errors }, { status: r.status });
}
