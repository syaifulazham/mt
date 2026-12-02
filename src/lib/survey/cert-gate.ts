import { NextResponse, type NextRequest } from "next/server";
import { db } from "@/lib/db";
import { inAudience } from "./audience";
import type { RecipientType } from "./shared";

// "Answer survey for the first next cert download": while such a survey is open,
// a portal user in its audience who has not answered it cannot download (or open)
// a certificate. The routes that serve certificate PDFs ask `certGate` first.
// Organizers are never gated; email-only surveys never gate.

export type CertGate = { id: string; title: string };

/** The oldest open, gated survey this person still has to answer, if any. */
export async function pendingCertGate(type: RecipientType, id: string): Promise<CertGate | null> {
  const now = new Date();
  const rows = await db.survey.findMany({
    where: {
      status: "PUBLISHED",
      OR: [{ closesAt: null }, { closesAt: { gt: now } }],
      ...(type === "MANAGER" ? { channelManager: true, managerCertGate: true } : { channelParticipant: true, participantCertGate: true }),
      recipients: { none: { recipientType: type, recipientId: id, responded: true } },
    },
    select: { id: true, title: true, stateIds: true, eventIds: true },
    orderBy: { publishedAt: "asc" },
    take: 20,
  });
  for (const s of rows) if (await inAudience(type, id, s)) return { id: s.id, title: s.title };
  return null;
}

/** A same-origin path to come back to, or null. */
export function safeNext(v: string | null | undefined): string | null {
  if (!v || v.length > 500 || !v.startsWith("/") || v.startsWith("//") || v.startsWith("/\\") || v.startsWith("/api/")) return null;
  return v;
}

/**
 * The response for a gated request: a redirect to the survey for a page
 * navigation, a small page with a link for a framed preview, and 409 JSON for
 * fetch() callers (which navigate to `url` themselves).
 */
export function certGateResponse(req: NextRequest, portal: "manager" | "participant", gate: CertGate): NextResponse {
  let back: string | null = null;
  const ref = req.headers.get("referer");
  if (ref) {
    try {
      const u = new URL(ref);
      if (u.host === req.headers.get("host") || u.origin === req.nextUrl.origin) back = safeNext(u.pathname + u.search);
    } catch { /* ignore */ }
  }
  back ??= `/${portal}/certificates`;
  const url = `/${portal}/surveys/${gate.id}?gate=cert&next=${encodeURIComponent(back)}`;
  const headers = { "Cache-Control": "private, no-store" };

  const dest = req.headers.get("sec-fetch-dest");
  // Relative Location: behind the proxy the request origin is the internal one.
  if (req.method === "GET" && dest === "document") return new NextResponse(null, { status: 303, headers: { ...headers, Location: url } });
  if (req.method === "GET" && dest === "iframe") {
    const ms = portal === "participant";
    const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
    const html = `<!doctype html><meta charset="utf-8"><meta name="robots" content="noindex">
<body style="font:14px system-ui,sans-serif;display:flex;align-items:center;justify-content:center;height:100vh;margin:0;color:#3f3f46;text-align:center">
<div style="max-width:28rem;padding:1rem"><p>${ms ? "Sila jawab kaji selidik ini sebelum memuat turun sijil:" : "Please answer this survey before downloading certificates:"}</p>
<p><strong>${esc(gate.title)}</strong></p>
<a href="${esc(url)}" target="_top" style="display:inline-block;margin-top:.5rem;padding:.5rem 1rem;border-radius:.5rem;background:#2563eb;color:#fff;text-decoration:none">${ms ? "Jawab kaji selidik" : "Answer survey"}</a></div>`;
    return new NextResponse(html, { status: 409, headers: { ...headers, "Content-Type": "text/html; charset=utf-8" } });
  }
  return NextResponse.json({ error: "SURVEY_REQUIRED", surveyId: gate.id, title: gate.title, url }, { status: 409, headers });
}

/** Gate check + response in one: null means go ahead. */
export async function certGate(req: NextRequest, type: RecipientType, id: string): Promise<NextResponse | null> {
  const gate = await pendingCertGate(type, id);
  return gate ? certGateResponse(req, type === "MANAGER" ? "manager" : "participant", gate) : null;
}
