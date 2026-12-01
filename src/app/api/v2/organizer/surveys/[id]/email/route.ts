import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { parseEmailSelection, previewEmail, queueInvitations } from "@/lib/survey/audience";
import { cancelPending, defaultSubject, DEFAULT_MESSAGE, emailIsLive, requeueFailed, sendNextBatches, surveyEmailHtml } from "@/lib/survey/email";
import { isOpen, lockSurvey, requireSurveyAdmin } from "@/lib/survey/server";
import { emailProgress } from "@/lib/survey/stats";

export const maxDuration = 60;

type Ctx = { params: Promise<{ id: string }> };
const unauthorized = () => NextResponse.json({ error: "Unauthorized" }, { status: 401 });
const bad = (error: string, status = 400) => NextResponse.json({ error }, { status });

export async function GET(_: NextRequest, { params }: Ctx) {
  if (!(await requireSurveyAdmin())) return unauthorized();
  const { id } = await params;
  const s = await db.survey.findUnique({ where: { id } });
  if (!s) return bad("Survey not found.", 404);
  return NextResponse.json({
    subject: s.emailSubject ?? defaultSubject(s),
    message: s.emailMessage ?? DEFAULT_MESSAGE,
    html: surveyEmailHtml(s, "Nama Penerima", "#"),
    live: emailIsLive(),
    progress: await emailProgress(id),
  });
}

// Sending is always two explicit steps by an organizer: "queue" (with the count
// they confirmed) and then "send", repeated by their browser until done.
export async function POST(req: NextRequest, { params }: Ctx) {
  if (!(await requireSurveyAdmin())) return unauthorized();
  const { id } = await params;
  const body = ((await req.json().catch(() => null)) ?? {}) as Record<string, unknown>;
  const s = await db.survey.findUnique({ where: { id } });
  if (!s) return bad("Survey not found.", 404);

  if (body.action === "content") {
    const subject = typeof body.subject === "string" ? body.subject.trim().replace(/\s+/g, " ").slice(0, 200) : "";
    const message = typeof body.message === "string" ? body.message.trim().slice(0, 5000) : "";
    if (!subject || !message) return bad("Subject and message are required.");
    const u = await db.survey.update({ where: { id }, data: { emailSubject: subject, emailMessage: message } });
    return NextResponse.json({ html: surveyEmailHtml(u, "Nama Penerima", "#") });
  }
  if (body.action === "preview")
    return NextResponse.json({ preview: await previewEmail(id, s, parseEmailSelection(body)) });
  if (body.action === "cancel") {
    const removed = await cancelPending(id);
    return NextResponse.json({ removed, progress: await emailProgress(id) });
  }

  if (!isOpen(s)) return bad("Publish the survey before sending email.", 409);
  if (!s.channelEmail) return bad("Email is not one of this survey's channels.", 409);

  if (body.action === "queue") {
    const sel = parseEmailSelection(body);
    if (!sel.managers && !sel.participants) return bad("Choose managers, participants or both.");
    const expected = typeof body.expected === "number" ? body.expected : -1;
    class CountChanged extends Error {}
    try {
      await db.$transaction(async (tx) => {
        await lockSurvey(tx, id, "UPDATE");
        if ((await queueInvitations(tx, id, s, sel)) !== expected) throw new CountChanged();
      }, { timeout: 60_000, maxWait: 10_000 });
    } catch (e) {
      if (e instanceof CountChanged) return bad("The number of recipients changed since you confirmed. Check the count again.", 409);
      throw e;
    }
    return NextResponse.json({ progress: await emailProgress(id) });
  }
  if (body.action === "send") {
    const result = await sendNextBatches(id);
    return NextResponse.json({ ...result, progress: await emailProgress(id) });
  }
  if (body.action === "retry") {
    await requeueFailed(id);
    return NextResponse.json({ progress: await emailProgress(id) });
  }
  return bad("Unknown action.");
}
