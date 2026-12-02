"use client";

import { useRef, useState } from "react";
import { AlertCircle, FileText, Loader2, Sparkles, Upload, Wand2, X } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { isOptionType, QUESTION_TYPE_LABEL, type QuestionDef, type SurveyInput } from "@/lib/survey/shared";
import { AI_ACCEPT, AI_MAX_BYTES, AI_MAX_FILES, AI_MAX_QUESTIONS, type SurveyDraft } from "@/lib/survey/ai-draft";
import { btnGhost, btnPrimary, errText, inputCls } from "./ui";

const EXAMPLES = [
  "Kepuasan peserta terhadap pengurusan pertandingan: pendaftaran, jadual, kemudahan, juri. Skala Lemah (1), Baik (3), Cemerlang (5).",
  "Maklum balas guru pengurus tentang portal dan komunikasi penganjur, 8 soalan.",
  "Follow the questionnaire in the attached document.",
];

type Result = { draft: SurveyDraft; skipped: string[]; dropped: number };

function detail(q: QuestionDef): string {
  if (isOptionType(q.type)) {
    const limits = [q.minSelect !== null && `min ${q.minSelect}`, q.maxSelect !== null && `max ${q.maxSelect}`].filter(Boolean).join(", ");
    return q.options.map((o) => (q.weighted ? `${o.label} (${o.weight})` : o.label)).join(" · ") + (limits ? ` — ${limits}` : "");
  }
  if (q.type === "TEXT") return "Free text";
  if (q.type === "SLIDER")
    return `${q.minValue}${q.minLabel ? ` (${q.minLabel})` : ""} – ${q.maxValue}${q.maxLabel ? ` (${q.maxLabel})` : ""}, step ${q.step}`;
  return [q.minValue !== null && `min ${q.minValue}`, q.maxValue !== null && `max ${q.maxValue}`, q.step === 1 && "whole numbers"].filter(Boolean).join(", ") || "Any number";
}

/**
 * AI helper of the composer: drafts questions from a request and/or documents.
 * The organizer picks which to add; everything stays editable and unsaved.
 */
export function SurveyAiDialog({ survey, room, onClose, onApply }: {
  survey: SurveyInput; room: number; onClose: () => void;
  onApply: (questions: QuestionDef[], replace: boolean, wording: { title: string; description: string } | null) => void;
}) {
  const [prompt, setPrompt] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [language, setLanguage] = useState("");
  const [count, setCount] = useState("");
  const [refine, setRefine] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<Result | null>(null);
  const [picked, setPicked] = useState<boolean[]>([]);
  const [wording, setWording] = useState(!survey.title.trim());
  const [replace, setReplace] = useState(false);
  const aborter = useRef<AbortController | null>(null);

  const size = files.reduce((n, f) => n + f.size, 0);
  const tooBig = size > AI_MAX_BYTES;
  const has = survey.questions.length;
  const chosen = result ? result.draft.questions.filter((_, i) => picked[i]) : [];
  const over = chosen.length - (replace ? room + has : room);

  async function generate(previous: SurveyDraft | null) {
    setBusy(true); setError("");
    const ctl = new AbortController();
    aborter.current = ctl;
    try {
      const fd = new FormData();
      fd.set("prompt", previous ? refine : prompt);
      fd.set("type", survey.type);
      fd.set("language", language);
      if (!previous) {
        fd.set("count", count);
        files.forEach((f) => fd.append("files", f));
      } else fd.set("previous", JSON.stringify(previous));
      fd.set("existing", JSON.stringify(replace ? [] : survey.questions.map((q) => q.text)));
      const res = await fetch("/api/v2/organizer/surveys/ai", { method: "POST", body: fd, signal: ctl.signal });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error ?? "The AI helper failed.");
      const r = j as Result;
      // A revision returns no new reading of the files: keep the earlier warning.
      setResult((old) => ({ ...r, skipped: previous ? old?.skipped ?? [] : r.skipped }));
      setPicked(r.draft.questions.map(() => true));
      if (previous) setRefine("");
    } catch (e) {
      if (!ctl.signal.aborted) setError(errText(e));
    } finally {
      if (!ctl.signal.aborted) setBusy(false);
    }
  }

  function close() { aborter.current?.abort(); onClose(); }
  const addFiles = (list: FileList | File[]) => setFiles((f) => [...f, ...list].slice(0, AI_MAX_FILES));

  return (
    <Dialog open onOpenChange={(o) => { if (!o) close(); }}>
      <DialogContent className="max-h-[92vh] max-w-5xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><Sparkles className="h-4 w-4 text-violet-600" />AI helper</DialogTitle>
          <DialogDescription>
            Describe the questions you need, attach a document (questionnaire, report, programme), or both. You review the draft before anything is added.
            The text and documents are sent to Google Gemini, so leave out personal data.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-5 px-6 pb-6 pt-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
          <div className="space-y-3">
            <textarea aria-label="Request" rows={6} maxLength={8000} className={inputCls} value={prompt} onChange={(e) => setPrompt(e.target.value)}
              placeholder="What should the survey find out, and from whom?" />
            <div className="flex flex-wrap gap-1.5">
              {EXAMPLES.map((x) => (
                <button key={x} type="button" onClick={() => setPrompt(x)} title={x}
                  className="max-w-full truncate rounded-full border bg-white px-2.5 py-1 text-left text-xs text-zinc-600 hover:border-violet-300 hover:text-violet-700">{x}</button>
              ))}
            </div>
            <label className="flex cursor-pointer items-center gap-2 rounded-md border border-dashed border-zinc-300 px-3 py-3 text-sm text-zinc-600 focus-within:ring-2 focus-within:ring-violet-400 hover:border-violet-400"
              onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); addFiles(e.dataTransfer.files); }}>
              <Upload className="h-4 w-4 shrink-0 text-zinc-400" />
              <span>Attach documents <span className="block text-xs text-zinc-500">PDF, Word (.docx), Excel, CSV, text or image. Up to {AI_MAX_FILES}, {AI_MAX_BYTES / 1024 / 1024} MB in total.</span></span>
              <input type="file" multiple accept={AI_ACCEPT} className="sr-only" onChange={(e) => { addFiles([...(e.target.files ?? [])]); e.target.value = ""; }} />
            </label>
            {files.map((f, i) => (
              <div key={`${f.name}-${i}`} className="flex items-center gap-2 rounded-md bg-zinc-50 px-2.5 py-1.5 text-xs">
                <FileText className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
                <span className="min-w-0 flex-1 truncate">{f.name}</span>
                <span className="text-zinc-500">{Math.max(1, Math.round(f.size / 1024)).toLocaleString()} KB</span>
                <button type="button" aria-label={`Remove ${f.name}`} onClick={() => setFiles((x) => x.filter((_, j) => j !== i))} className="text-zinc-400 hover:text-rose-600"><X className="h-3.5 w-3.5" /></button>
              </div>
            ))}
            {tooBig && <p className="text-xs text-rose-600">The documents exceed {AI_MAX_BYTES / 1024 / 1024} MB in total.</p>}
            <div className="grid grid-cols-2 gap-3">
              <label className="block"><span className="mb-1 block text-xs font-medium text-zinc-500">Language</span>
                <select className={inputCls} value={language} onChange={(e) => setLanguage(e.target.value)}>
                  <option value="">As in the request</option><option value="ms">Bahasa Melayu</option><option value="en">English</option><option value="both">Both</option>
                </select>
              </label>
              <label className="block"><span className="mb-1 block text-xs font-medium text-zinc-500">Number of questions</span>
                <input type="number" min={1} max={AI_MAX_QUESTIONS} placeholder="Auto" className={inputCls} value={count} onChange={(e) => setCount(e.target.value)} />
              </label>
            </div>
            <button type="button" className={`${btnPrimary} w-full`} disabled={busy || tooBig || (!prompt.trim() && !files.length)} onClick={() => void generate(null)}>
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Wand2 className="h-4 w-4" />}{result ? "Draft again" : "Draft questions"}
            </button>
            {error && <p role="alert" className="flex items-start gap-1.5 text-sm text-rose-600"><AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />{error}</p>}
          </div>

          <div className="min-w-0 space-y-3" aria-live="polite" aria-busy={busy}>
            {!result ? (
              <div className="flex h-full min-h-60 items-center justify-center gap-2 rounded-md border border-dashed text-sm text-zinc-500">
                {busy ? <><Loader2 className="h-4 w-4 animate-spin text-violet-600" />Drafting questions…</> : "The draft appears here."}
              </div>
            ) : (
              <>
                {result.draft.notes && <p className="rounded-md bg-violet-50 px-3 py-2 text-xs text-violet-900">{result.draft.notes}</p>}
                {result.skipped.length > 0 && <p className="text-xs text-amber-700">Could not be read: {result.skipped.join(", ")}</p>}
                {result.dropped > 0 && <p className="text-xs text-amber-700">{result.dropped} suggested question(s) could not be used and were left out.</p>}
                {(result.draft.title || result.draft.description) && (
                  <label className="flex items-start gap-2 rounded-md border px-3 py-2 text-sm">
                    <input type="checkbox" className="mt-0.5 h-4 w-4 accent-violet-600" checked={wording} onChange={(e) => setWording(e.target.checked)} />
                    <span className="min-w-0"><span className="text-xs text-zinc-500">Use this title and introduction</span>
                      <span className="block font-semibold text-zinc-900">{result.draft.title}</span>
                      <span className="block text-xs text-zinc-600">{result.draft.description}</span></span>
                  </label>
                )}
                <div className="flex items-center justify-between text-xs text-zinc-500">
                  <span>{chosen.length} of {result.draft.questions.length} selected</span>
                  <button type="button" className="text-violet-600 hover:underline" onClick={() => setPicked((p) => p.map(() => chosen.length < p.length))}>
                    {chosen.length < picked.length ? "Select all" : "Select none"}
                  </button>
                </div>
                <div className="max-h-[42vh] space-y-2 overflow-y-auto">
                  {result.draft.questions.map((q, i) => (
                    <label key={i} className={`flex items-start gap-2 rounded-md border px-3 py-2 text-sm ${picked[i] ? "" : "opacity-50"}`}>
                      <input type="checkbox" className="mt-0.5 h-4 w-4 accent-violet-600" checked={picked[i] ?? false} onChange={(e) => setPicked((p) => p.map((v, j) => (j === i ? e.target.checked : v)))} />
                      <span className="min-w-0">
                        <span className="block font-medium text-zinc-900">{i + 1}. {q.text}{q.required && <span className="text-rose-500"> *</span>}</span>
                        {q.helpText && <span className="block text-xs text-zinc-500">{q.helpText}</span>}
                        <span className="block text-xs text-zinc-600"><b className="font-medium text-violet-700">{QUESTION_TYPE_LABEL[q.type]}{q.weighted && ", weighted"}</b>: {detail(q)}</span>
                      </span>
                    </label>
                  ))}
                </div>
                <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (refine.trim() && !busy) void generate(result.draft); }}>
                  <input aria-label="Ask for changes" className={inputCls} maxLength={2000} value={refine} onChange={(e) => setRefine(e.target.value)} placeholder="Ask for changes, e.g. make question 2 a slider from 1 to 10" />
                  <button type="submit" className={`${btnGhost} shrink-0`} disabled={busy || !refine.trim()}>{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Wand2 className="h-4 w-4" />}Revise</button>
                </form>
                {has > 0 && (
                  <label className="flex items-center gap-2 text-sm text-zinc-800">
                    <input type="checkbox" className="h-4 w-4 accent-violet-600" checked={replace} onChange={(e) => setReplace(e.target.checked)} />
                    Replace the {has} question(s) already in the survey
                  </label>
                )}
                {over > 0 && <p className="text-xs text-rose-600">A survey holds at most 100 questions: deselect {over}.</p>}
                <div className="flex justify-end gap-2">
                  <button type="button" className={btnGhost} onClick={close}>Cancel</button>
                  <button type="button" className={btnPrimary} disabled={busy || !chosen.length || over > 0}
                    onClick={() => onApply(chosen, replace, wording ? { title: result.draft.title, description: result.draft.description } : null)}>
                    {replace ? "Replace with" : "Add"} {chosen.length} question(s)
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
