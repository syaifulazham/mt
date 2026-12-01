import { NextRequest, NextResponse } from "next/server";
import { fileParts } from "@/lib/judging-template-ai";
import { requireSurveyAdmin } from "@/lib/survey/server";
import { draftSurvey, surveyAiAvailable } from "@/lib/survey/ai";
import { AI_MAX_BYTES, AI_MAX_FILES, AI_MAX_QUESTIONS, cleanSurveyDraft, type SurveyDraft } from "@/lib/survey/ai-draft";

export const maxDuration = 120;

const err = (error: string, status = 400) => NextResponse.json({ error }, { status });
const LANGUAGE: Record<string, string> = { ms: "Bahasa Melayu", en: "English", both: "Bahasa Melayu followed by English in brackets, for every question and option" };

// POST multipart/form-data { prompt, files[], type, language, count, existing?, previous? }
// → { draft, files, skipped, dropped }. Nothing is stored.
export async function POST(req: NextRequest) {
  const user = await requireSurveyAdmin();
  if (!user) return err("Unauthorized", 401);
  if (!surveyAiAvailable()) return err("The AI helper is not configured on this server.", 503);

  const form = await req.formData().catch(() => null);
  if (!form) return err("Invalid request.");
  const prompt = String(form.get("prompt") ?? "").slice(0, 8000);
  const files = form.getAll("files").filter((f): f is File => f instanceof File && f.size > 0);
  if (files.length > AI_MAX_FILES) return err(`At most ${AI_MAX_FILES} documents.`);
  if (files.reduce((n, f) => n + f.size, 0) > AI_MAX_BYTES) return err(`The documents exceed ${AI_MAX_BYTES / 1024 / 1024} MB in total.`, 413);

  let existing: string[] = [];
  let previous: SurveyDraft | null = null;
  try {
    const e: unknown = JSON.parse(String(form.get("existing") ?? "[]"));
    if (Array.isArray(e)) existing = e.filter((t): t is string => typeof t === "string" && !!t.trim()).slice(0, 100).map((t) => t.slice(0, 300));
    const p = form.get("previous");
    if (typeof p === "string" && p) {
      const c = cleanSurveyDraft(JSON.parse(p));
      previous = { title: c.title, description: c.description, notes: "", questions: c.questions };
    }
  } catch { return err("Invalid request."); }
  if (!prompt.trim() && !files.length) return err("Write a request or attach a document.");

  const { parts, names, skipped } = await fileParts(files);
  if (!prompt.trim() && !parts.length) return err(`Could not read: ${skipped.join(", ")}. Use PDF, Word (.docx), Excel, CSV, text or an image.`, 422);

  const n = Number(form.get("count"));
  try {
    const { dropped, ...draft } = await draftSurvey({
      prompt, parts, existing, previous, user,
      type: form.get("type") === "POLL" ? "POLL" : "SURVEY",
      language: LANGUAGE[String(form.get("language") ?? "")] ?? null,
      count: Number.isInteger(n) && n > 0 ? Math.min(n, AI_MAX_QUESTIONS) : null,
    });
    if (!draft.questions.length)
      return err(draft.notes ? `No usable questions: ${draft.notes}` : "The AI helper found no usable questions. Try a more specific request.", 422);
    return NextResponse.json({ draft, files: names, skipped, dropped });
  } catch (e) {
    console.error("[survey-ai]", e);
    return err("The AI helper could not draft the questions. Try again, or change the request or documents.", 422);
  }
}
