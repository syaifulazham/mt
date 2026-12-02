// What the AI helper returns, and its clean-up. Shared with the browser: no
// server imports here.
import { isOptionType, parseSurveyInput, QUESTION_TYPES, type QuestionDef, type QuestionType } from "./shared";

/** A suggestion only: nothing is stored until the organizer adds it and saves. Ids are assigned by the composer. */
export type SurveyDraft = { title: string; description: string; notes: string; questions: QuestionDef[] };

export const AI_MAX_FILES = 5;
// Next truncates request bodies above 10 MB that pass through the middleware.
export const AI_MAX_BYTES = 9 * 1024 * 1024;
export const AI_MAX_QUESTIONS = 50;
export const AI_ACCEPT = ".pdf,.docx,.xlsx,.xls,.csv,.txt,.md,.png,.jpg,.jpeg,.webp";

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (v && typeof v === "object" && !Array.isArray(v) ? (v as Obj) : {});
const list = (v: unknown) => (Array.isArray(v) ? v : []);
const text = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const num = (v: unknown) => {
  const n = typeof v === "string" && v.trim() ? Number(v) : v;
  return typeof n === "number" && Number.isFinite(n) ? n : null;
};

/** Turns one model question into something the composer can publish as is, or drops it. */
function cleanQuestion(raw: unknown): QuestionDef | null {
  const q = obj(raw);
  let type = String(q.type ?? "").toUpperCase() as QuestionType;
  const wording = text(q.text, 1000);
  if (!QUESTION_TYPES.includes(type) || !wording) return null;

  let options: QuestionDef["options"] = [];
  let weighted = false;
  if (isOptionType(type)) {
    const seen = new Set<string>();
    for (const r of list(q.options)) {
      const o = obj(r);
      const label = text(typeof r === "string" ? r : o.label, 300);
      if (!label || seen.has(label.toLowerCase()) || options.length >= 50) continue;
      seen.add(label.toLowerCase());
      options.push({ id: "", label, weight: num(o.weight) });
    }
    if (options.length < 2) return null;
    if (type === "BINARY" && options.length > 2) type = "SINGLE";
    weighted = q.weighted === true && options.every((o) => o.weight !== null);
    if (!weighted) options = options.map((o) => ({ ...o, weight: null }));
  }

  let minSelect: number | null = null, maxSelect: number | null = null;
  if (type === "MULTIPLE") {
    const clamp = (v: unknown) => { const n = num(v); return n !== null && n >= 1 ? Math.min(Math.round(n), options.length) : null; };
    minSelect = clamp(q.minSelect);
    maxSelect = clamp(q.maxSelect);
    if (minSelect !== null && maxSelect !== null && minSelect > maxSelect) minSelect = null;
  }

  let minValue: number | null = null, maxValue: number | null = null, step: number | null = null;
  if (type === "SLIDER") {
    minValue = num(q.minValue) ?? 0;
    maxValue = num(q.maxValue) ?? 10;
    if (minValue >= maxValue) { minValue = 0; maxValue = 10; }
    const range = maxValue - minValue;
    step = num(q.step) ?? (range <= 1 ? range / 10 : 1);
    if (step <= 0 || step > range || range / step > 10_000) step = range <= 1 ? range / 10 : range > 10_000 ? range / 100 : 1;
  } else if (type === "NUMBER") {
    minValue = num(q.minValue);
    maxValue = num(q.maxValue);
    if (minValue !== null && maxValue !== null && minValue > maxValue) minValue = maxValue = null;
    step = num(q.step) === 1 ? 1 : null;
  }

  return {
    id: "", type, text: wording, helpText: text(q.helpText, 1000) || null, required: q.required !== false, weighted,
    minSelect, maxSelect, minValue, maxValue, step,
    minLabel: type === "SLIDER" ? text(q.minLabel, 100) || null : null,
    maxLabel: type === "SLIDER" ? text(q.maxLabel, 100) || null : null,
    sliderButtons: false,
    options,
  };
}

/** `dropped` counts questions that could not be used. */
export function cleanSurveyDraft(raw: unknown): SurveyDraft & { dropped: number } {
  const o = obj(raw);
  const all = list(o.questions);
  const title = text(o.title, 200);
  const usable = all.map(cleanQuestion).filter((q): q is QuestionDef => q !== null).slice(0, AI_MAX_QUESTIONS);
  // Same normalisation a save applies, so what is previewed is what is stored.
  const parsed = parseSurveyInput({ title: title || "-", questions: usable });
  const questions = "data" in parsed ? parsed.data.questions : [];
  return { title, description: text(o.description, 5000), notes: text(o.notes, 1000), questions, dropped: all.length - questions.length };
}
