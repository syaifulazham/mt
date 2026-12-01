import { Resend } from "resend";
import { db } from "@/lib/db";
import { buildEmailHtml } from "@/lib/email/templates";
import { isOpen } from "./server";

const FROM = "Techlympics <noreply@techlympics.my>";
const CHUNK = 100; // provider's batch limit
const BATCHES_PER_REQUEST = 5;
const PAUSE_MS = 600; // between batches, for the provider's rate limit
const STALE_MIN = 10;

/** Only production ever reaches the mail provider; elsewhere sending is simulated. */
export const emailIsLive = () => process.env.NODE_ENV === "production";

const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

const baseUrl = () => (process.env.NEXT_PUBLIC_APP_URL || "https://techlympics.my").replace(/\/+$/, "");

export const defaultSubject = (s: { title: string; type: string }) =>
  `${s.type === "POLL" ? "Undian" : "Kaji selidik"}: ${s.title}`.slice(0, 200);
export const DEFAULT_MESSAGE =
  "Anda dijemput untuk memberi maklum balas. Sila klik butang di bawah untuk menjawab.\n\nYou are invited to give your feedback. Please click the button below to answer.";

export function surveyEmailHtml(s: { title: string; emailMessage: string | null; anonymous: boolean }, name: string | null, link: string) {
  const body = esc(s.emailMessage?.trim() || DEFAULT_MESSAGE).replace(/\r?\n/g, "<br/>");
  return buildEmailHtml(`
    ${name ? `<p style="margin:0 0 16px;">${esc(name)},</p>` : ""}
    <h2 style="margin:0 0 12px;font-size:18px;color:#3b0764;">${esc(s.title)}</h2>
    <p style="margin:0 0 24px;">${body}</p>
    <table cellpadding="0" cellspacing="0" border="0"><tr><td bgcolor="#5b21b6" style="background:#5b21b6;border-radius:8px;">
      <a href="${link}" style="display:inline-block;padding:12px 28px;color:#ffffff;font-weight:bold;text-decoration:none;">Jawab / Answer</a>
    </td></tr></table>
    <p style="margin:24px 0 0;font-size:12px;color:#6b7280;">
      Pautan ini khas untuk anda dan hanya boleh dijawab sekali. / This link is personal to you and can be answered once.
      ${s.anonymous ? "<br/>Jawapan anda tanpa nama. / Your answers are anonymous." : ""}
    </p>`, true, false);
}

type Claimed = { id: string; name: string | null; email: string; token: string };

/** Take the next batch; SKIP LOCKED keeps two senders from taking the same people. */
const claim = (surveyId: string) => db.$queryRaw<Claimed[]>`
  UPDATE survey_recipients SET "emailStatus" = 'SENDING', "claimedAt" = now() AT TIME ZONE 'utc', "emailError" = NULL
  WHERE id IN (
    SELECT id FROM survey_recipients
    WHERE "surveyId" = ${surveyId} AND "emailStatus" = 'PENDING' AND NOT responded
    ORDER BY id LIMIT ${CHUNK}::int FOR UPDATE SKIP LOCKED)
  RETURNING id, name, email, token`;

export type SendResult = { sent: number; failed: number; stopped: "CLOSED" | "RATE_LIMITED" | null; simulated: boolean };

/**
 * Send a few batches of queued invitations. The organizer's browser calls this
 * repeatedly, so closing the page pauses sending and no request runs for long.
 */
export async function sendNextBatches(surveyId: string): Promise<SendResult> {
  const live = emailIsLive();
  const resend = live ? new Resend(process.env.RESEND_API_KEY!) : null;
  const out: SendResult = { sent: 0, failed: 0, stopped: null, simulated: !live };

  for (let i = 0; i < BATCHES_PER_REQUEST; i++) {
    const s = await db.survey.findUnique({ where: { id: surveyId } });
    if (!s || !isOpen(s) || !s.channelEmail) { out.stopped = "CLOSED"; break; }
    const rows = await claim(surveyId);
    if (!rows.length) break;
    const ids = rows.map((r) => r.id);

    if (!resend) {
      await db.surveyRecipient.updateMany({ where: { id: { in: ids } }, data: { emailStatus: "SENT", sentAt: new Date() } });
      out.sent += rows.length;
      continue;
    }

    const { error } = await resend.batch.send(rows.map((r) => ({
      from: FROM,
      to: [r.email],
      subject: s.emailSubject?.trim() || defaultSubject(s),
      html: surveyEmailHtml(s, r.name, `${baseUrl()}/survey/${r.token}`),
    })));

    if (error && /rate_limit/i.test(error.name)) {
      await db.surveyRecipient.updateMany({ where: { id: { in: ids } }, data: { emailStatus: "PENDING" } });
      out.stopped = "RATE_LIMITED";
      break;
    }
    if (error) {
      await db.surveyRecipient.updateMany({
        where: { id: { in: ids } }, data: { emailStatus: "FAILED", emailError: error.message.slice(0, 500) },
      });
      out.failed += rows.length;
    } else {
      await db.surveyRecipient.updateMany({ where: { id: { in: ids } }, data: { emailStatus: "SENT", sentAt: new Date() } });
      out.sent += rows.length;
    }
    await new Promise((r) => setTimeout(r, PAUSE_MS));
  }
  return out;
}

/** Put failed (and abandoned, >10 min in SENDING) invitations back in the queue. */
export const requeueFailed = (surveyId: string) => db.$executeRaw`
  UPDATE survey_recipients SET "emailStatus" = 'PENDING', "emailError" = NULL
  WHERE "surveyId" = ${surveyId} AND NOT responded AND ("emailStatus" = 'FAILED'
    OR ("emailStatus" = 'SENDING' AND "claimedAt" < (now() AT TIME ZONE 'utc') - make_interval(mins => ${STALE_MIN}::int)))`;

/** Drop invitations that have not gone out. */
export const cancelPending = async (surveyId: string) =>
  (await db.surveyRecipient.deleteMany({ where: { surveyId, emailStatus: "PENDING", responded: false } })).count;
