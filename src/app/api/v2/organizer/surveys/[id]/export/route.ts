import { NextRequest, NextResponse } from "next/server";
import { loadSurvey, questionDefs, requireSurveyAdmin } from "@/lib/survey/server";
import { parseResponseFilter, responsePage, responseWhere } from "@/lib/survey/responses";
import { CHANNEL_LABEL, isOptionType, type SurveyChannel } from "@/lib/survey/shared";

const CHUNK = 500;

/** Quoted, and neutralised when a spreadsheet would read it as a formula. */
const cell = (v: string | number | null) => {
  if (v === null) return "";
  if (typeof v === "number") return String(v);
  return `"${(/^[=+\-@\t\r]/.test(v) ? `'${v}` : v).replace(/"/g, '""')}"`;
};

// CSV of every (filtered) response, streamed in pages.
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  if (!(await requireSurveyAdmin())) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { id } = await params;
  const s = await loadSurvey(id);
  if (!s) return NextResponse.json({ error: "Survey not found." }, { status: 404 });
  const questions = questionDefs(s);
  const where = responseWhere(id, parseResponseFilter(new URL(req.url).searchParams));
  // Responses arriving mid-export would shift the pages; leave them out.
  if (!s.anonymous) where.submittedAt = { lte: new Date() };

  const head = [
    ...(s.anonymous ? [] : ["Name", "Contingent"]), "Respondent", "Channel", "Submitted",
    ...questions.flatMap((q, i) => [`Q${i + 1}. ${q.text}`, ...(q.weighted ? [`Q${i + 1} weight`] : [])]),
  ];
  const enc = new TextEncoder();
  let skip = 0;
  const stream = new ReadableStream<Uint8Array>({
    start(c) { c.enqueue(enc.encode("﻿" + head.map(cell).join(",") + "\r\n")); },
    async pull(c) {
      const rows = await responsePage(where, s.anonymous, { take: CHUNK, skip });
      skip += rows.length;
      for (const r of rows) {
        const when = new Date(new Date(r.submittedAt).getTime() + 8 * 3_600_000).toISOString(); // Malaysia time
        c.enqueue(enc.encode([
          ...(s.anonymous ? [] : [r.name, r.contingent]),
          r.respondentType === "MANAGER" ? "Manager" : "Participant",
          CHANNEL_LABEL[r.channel as SurveyChannel],
          s.anonymous ? r.submittedAt.slice(0, 10) : when.slice(0, 16).replace("T", " "),
          ...questions.flatMap((q) => {
            const a = r.answers[q.id];
            if (q.type === "TEXT") return [a?.text ?? null];
            if (!isOptionType(q.type)) return [a?.number ?? null];
            const chosen = q.options.filter((o) => a?.optionIds.includes(o.id));
            return [
              a ? chosen.map((o) => o.label).join("; ") : null,
              ...(q.weighted ? [a ? chosen.reduce((sum, o) => sum + (o.weight ?? 0), 0) : null] : []),
            ];
          }),
        ].map(cell).join(",") + "\r\n"));
      }
      if (rows.length < CHUNK) c.close();
    },
  });
  return new NextResponse(stream, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="survey-${id.slice(0, 8)}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
