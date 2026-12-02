"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowRight, Award, CheckCircle2, EyeOff, Info, Loader2, Lock } from "lucide-react";
import {
  MAX_SLIDER_BUTTONS, SURVEY_TEXT, TEXT_MAX, sliderValues, validateAnswers,
  type AnswerError, type AnswerMap, type PollTotals, type PublicQuestion, type RespondentView, type SurveyLang,
} from "@/lib/survey/shared";

// The fill-in form, shared by the manager portal, the participant portal and the
// emailed page. `endpoint` receives { answers }.

export function SurveyForm({ survey: initial, endpoint, lang, preview = false, certGate = false, next = null }: {
  survey: RespondentView; endpoint: string; lang: SurveyLang; preview?: boolean;
  /** Sent here by a certificate download that this survey gates. */
  certGate?: boolean;
  /** Where to go back to once answered (a same-origin path). */
  next?: string | null;
}) {
  const t = SURVEY_TEXT[lang];
  const [survey, setSurvey] = useState(initial);
  const [answers, setAnswers] = useState<AnswerMap>({});
  const [errors, setErrors] = useState<AnswerError[]>([]);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState("");
  const [justSent, setJustSent] = useState(false);

  const set = (id: string, v: string[] | number | string | undefined) => {
    setErrors((es) => es.filter((e) => e.questionId !== id));
    setAnswers((a) => {
      const next = { ...a };
      if (v === undefined || (Array.isArray(v) && v.length === 0) || v === "") delete next[id];
      else next[id] = v;
      return next;
    });
  };

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setFailure("");
    const local = validateAnswers(survey.questions.map((q) => ({ ...q, weighted: false, options: q.options.map((o) => ({ ...o, weight: null })) })), answers);
    if (local.errors.length) { showErrors(local.errors); return; }
    if (preview) return; // the composer's preview records nothing
    setBusy(true);
    try {
      const res = await fetch(endpoint, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ answers }),
      });
      const j = await res.json().catch(() => ({}));
      if (res.ok) { setSurvey(j.survey); setJustSent(true); window.scrollTo({ top: 0 }); }
      else if (j.error === "ALREADY_RESPONDED") setSurvey((s) => ({ ...s, responded: true }));
      else if (j.error === "CLOSED") setSurvey((s) => ({ ...s, open: false }));
      else if (j.error === "INVALID") showErrors(j.errors ?? []);
      else setFailure(j.error === "NOT_FOUND" ? t.invalid : t.failed);
    } catch {
      setFailure(t.failed);
    } finally {
      setBusy(false);
    }
  }

  function showErrors(es: AnswerError[]) {
    setErrors(es);
    setFailure(es.some((e) => e.code === "STALE") ? t.err.STALE : t.fix);
    const first = es.find((e) => e.questionId);
    if (first) document.getElementById(`q-${first.questionId}`)?.scrollIntoView({ block: "center", behavior: "smooth" });
  }

  const head = (
    <div className="space-y-1.5">
      <p className="text-xs font-semibold uppercase tracking-wide text-violet-600 dark:text-violet-400">
        {survey.type === "POLL" ? t.poll : t.survey}
      </p>
      <h1 className="text-xl font-bold text-zinc-900 dark:text-zinc-100">{survey.title}</h1>
      {survey.description && <p className="whitespace-pre-line text-sm text-zinc-600 dark:text-zinc-400">{survey.description}</p>}
    </div>
  );

  if (survey.responded)
    return (
      <div className="space-y-5">
        {head}
        <Notice icon={CheckCircle2} tone="ok" title={t.thanks} text={justSent ? t.thanksText : t.already} />
        {next && (
          <Link href={next} className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700">
            {t.continueCert} <ArrowRight className="h-4 w-4" />
          </Link>
        )}
        {survey.totals && <Totals questions={survey.questions} totals={survey.totals} lang={lang} />}
      </div>
    );
  if (!survey.open)
    return (
      <div className="space-y-5">
        {head}<Notice icon={Lock} tone="muted" title={t.closed} text={t.closedText} />
        {next && <Link href={next} className="inline-flex items-center gap-1.5 text-sm font-medium text-blue-600 hover:underline">{t.continueCert} <ArrowRight className="h-4 w-4" /></Link>}
      </div>
    );

  return (
    <form onSubmit={submit} noValidate className="space-y-5">
      {head}
      {certGate && <Notice icon={Award} tone="warn" text={t.certGate} />}
      <Notice icon={survey.anonymous ? EyeOff : Info} tone="muted" text={survey.anonymous ? t.anonymous : t.named} />
      {survey.questions.map((q, i) => {
        const err = errors.find((e) => e.questionId === q.id);
        return (
          <fieldset
            key={q.id} id={`q-${q.id}`}
            aria-describedby={err ? `e-${q.id}` : undefined}
            className={`rounded-xl border bg-white p-4 dark:bg-zinc-900 ${err ? "border-rose-400" : "border-zinc-200 dark:border-zinc-800"}`}
          >
            <legend className="sr-only">{q.text}</legend>
            <p className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
              {i + 1}. {q.text}
              {q.required && <span className="ml-1 text-rose-500" title={t.required} aria-label={t.required}>*</span>}
            </p>
            {q.helpText && <p className="mt-0.5 whitespace-pre-line text-xs text-zinc-500 dark:text-zinc-400">{q.helpText}</p>}
            <div className="mt-3"><Field q={q} value={answers[q.id]} onChange={(v) => set(q.id, v)} lang={lang} /></div>
            {err && <p id={`e-${q.id}`} className="mt-2 text-xs font-medium text-rose-600">{t.err[err.code].replace("{n}", String(err.n ?? ""))}</p>}
          </fieldset>
        );
      })}
      {failure && <p role="alert" className="text-sm font-medium text-rose-600">{failure}</p>}
      <div className="space-y-2">
        <button type="submit" disabled={busy}
          className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-violet-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-violet-700 disabled:opacity-60 sm:w-auto">
          {busy && <Loader2 className="h-4 w-4 animate-spin" />}
          {busy ? t.submitting : t.submit}
        </button>
        <p className="text-xs text-zinc-500 dark:text-zinc-400">{t.confirm}</p>
      </div>
    </form>
  );
}

function Field({ q, value, onChange, lang }: {
  q: PublicQuestion; value: string[] | number | string | undefined; onChange: (v: string[] | number | string | undefined) => void; lang: SurveyLang;
}) {
  const t = SURVEY_TEXT[lang];
  const [text, setText] = useState("");

  if (q.type === "DROPDOWN") {
    const chosen = Array.isArray(value) ? value[0] ?? "" : "";
    return (
      <select
        value={chosen} aria-label={q.text}
        onChange={(e) => onChange(e.target.value ? [e.target.value] : undefined)}
        className="w-full max-w-md rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 focus:outline-none focus:ring-2 focus:ring-violet-400 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
      >
        {/* An unanswered optional dropdown can be set back to nothing. */}
        <option value="" disabled={q.required && !!chosen}>{t.pick}</option>
        {q.options.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
      </select>
    );
  }

  if (q.type === "TEXT") {
    const v = typeof value === "string" ? value : "";
    return (
      <div>
        <textarea
          value={v} rows={4} maxLength={TEXT_MAX} aria-label={q.text}
          onChange={(e) => onChange(e.target.value)}
          className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 focus:outline-none focus:ring-2 focus:ring-violet-400 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
        />
        <p className="mt-1 text-right text-xs tabular-nums text-zinc-400">{v.length} / {TEXT_MAX} {t.chars}</p>
      </div>
    );
  }

  if (q.type === "BINARY" || q.type === "SINGLE" || q.type === "MULTIPLE") {
    const multi = q.type === "MULTIPLE";
    const chosen = Array.isArray(value) ? value : [];
    const limit = [q.minSelect ? `min ${q.minSelect}` : "", q.maxSelect ? `max ${q.maxSelect}` : ""].filter(Boolean).join(", ");
    return (
      <div>
        <p className="mb-2 text-xs text-zinc-500 dark:text-zinc-400">{multi ? t.chooseMany : t.choose}{limit && ` (${limit})`}</p>
        <div className={q.type === "BINARY" ? "grid gap-2 sm:grid-cols-2" : "space-y-2"}>
          {q.options.map((o) => {
            const on = chosen.includes(o.id);
            return (
              <label key={o.id}
                className={`flex cursor-pointer items-center gap-3 rounded-lg border px-3 py-2.5 text-sm transition-colors ${
                  on ? "border-violet-500 bg-violet-50 text-violet-900 dark:bg-violet-950/40 dark:text-violet-200"
                     : "border-zinc-200 text-zinc-700 hover:bg-zinc-50 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"}`}>
                <input
                  type={multi ? "checkbox" : "radio"} name={q.id} checked={on} className="h-4 w-4 shrink-0 accent-violet-600"
                  onChange={() => onChange(multi ? (on ? chosen.filter((x) => x !== o.id) : [...chosen, o.id]) : [o.id])}
                />
                {o.label}
              </label>
            );
          })}
        </div>
        {!multi && !q.required && chosen.length > 0 && <Clear label={t.clear} onClick={() => onChange(undefined)} />}
      </div>
    );
  }

  if (q.type === "NUMBER") {
    const range = [q.minValue !== null ? `min ${q.minValue}` : "", q.maxValue !== null ? `max ${q.maxValue}` : ""].filter(Boolean).join(", ");
    return (
      <div className="flex flex-wrap items-center gap-3">
        <input
          type="number" inputMode="decimal" step={q.step === 1 ? 1 : "any"} min={q.minValue ?? undefined} max={q.maxValue ?? undefined}
          value={text} aria-label={q.text}
          onChange={(e) => {
            setText(e.target.value);
            const n = e.target.value === "" ? undefined : Number(e.target.value);
            onChange(n === undefined || Number.isFinite(n) ? n : undefined);
          }}
          className="w-40 rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 focus:outline-none focus:ring-2 focus:ring-violet-400 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
        />
        {range && <span className="text-xs text-zinc-500 dark:text-zinc-400">{range}</span>}
      </div>
    );
  }

  // SLIDER — nothing is recorded until it is moved or clicked.
  const min = q.minValue ?? 0, max = q.maxValue ?? 100, step = q.step ?? 1;
  const top = min + Math.floor((max - min) / step + 1e-9) * step; // last value on the step grid
  const v = typeof value === "number" ? value : null;
  const mid = min + Math.round((top - min) / step / 2) * step;
  // Undo binary drift (0.1 + 0.2) so the stored value is what is displayed.
  const pick = (raw: string) => onChange(Number((min + Math.round((Number(raw) - min) / step) * step).toFixed(6)));
  const values = q.sliderButtons ? sliderValues(min, max, step) : [];
  if (values.length > 0 && values.length <= MAX_SLIDER_BUTTONS) {
    return (
      <div>
        <div role="radiogroup" aria-label={q.text} className="flex gap-1.5 overflow-x-auto pb-1">
          {values.map((n) => {
            const on = v === n;
            return (
              <button key={n} type="button" role="radio" aria-checked={on} onClick={() => onChange(n)}
                className={`min-w-11 flex-1 rounded-lg border px-2 py-2.5 text-sm font-semibold tabular-nums transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-violet-400 ${
                  on ? "border-violet-600 bg-violet-600 text-white shadow-sm"
                     : "border-zinc-300 bg-white text-zinc-700 hover:border-violet-400 hover:bg-violet-50 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-200 dark:hover:bg-violet-950/40"}`}>
                {n}
              </button>
            );
          })}
        </div>
        {(q.minLabel || q.maxLabel) && (
          <div className="mt-1 flex justify-between gap-4 text-xs text-zinc-500 dark:text-zinc-400">
            <span>{q.minLabel}</span>
            <span className="text-right">{q.maxLabel}</span>
          </div>
        )}
        {v !== null && !q.required && <Clear label={t.clear} onClick={() => onChange(undefined)} />}
      </div>
    );
  }
  return (
    <div>
      <div className="flex items-center gap-4">
        <input
          type="range" min={min} max={top} step={step} value={v ?? mid} aria-label={q.text}
          aria-valuetext={v === null ? t.notSet : String(v)}
          onChange={(e) => pick(e.target.value)}
          onClick={(e) => pick(e.currentTarget.value)}
          className={`h-2 flex-1 cursor-pointer accent-violet-600 ${v === null ? "opacity-50" : ""}`}
        />
        <span className="min-w-12 rounded-md bg-zinc-100 px-2 py-1 text-center text-sm font-semibold tabular-nums text-zinc-900 dark:bg-zinc-800 dark:text-zinc-100">
          {v ?? "–"}
        </span>
      </div>
      <div className="mt-1 flex justify-between gap-4 pr-16 text-xs text-zinc-500 dark:text-zinc-400">
        <span>{min}{q.minLabel && ` · ${q.minLabel}`}</span>
        <span className="text-right">{max}{q.maxLabel && ` · ${q.maxLabel}`}</span>
      </div>
      {v === null ? <p className="mt-1 text-xs text-zinc-400">{t.notSet}</p>
        : !q.required && <Clear label={t.clear} onClick={() => onChange(undefined)} />}
    </div>
  );
}

const Clear = ({ label, onClick }: { label: string; onClick: () => void }) => (
  <button type="button" onClick={onClick} className="mt-2 text-xs text-zinc-500 underline hover:text-zinc-800 dark:hover:text-zinc-200">{label}</button>
);

function Notice({ icon: Icon, tone, title, text }: { icon: React.ElementType; tone: "ok" | "muted" | "warn"; title?: string; text: string }) {
  return (
    <div className={`flex gap-3 rounded-xl border p-4 text-sm ${
      tone === "ok" ? "border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/30 dark:text-emerald-200"
      : tone === "warn" ? "border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-200"
                    : "border-zinc-200 bg-zinc-50 text-zinc-600 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-400"}`}>
      <Icon className="mt-0.5 h-4 w-4 shrink-0" />
      <div>{title && <p className="font-semibold">{title}</p>}<p>{text}</p></div>
    </div>
  );
}

function Totals({ questions, totals, lang }: { questions: PublicQuestion[]; totals: PollTotals; lang: SurveyLang }) {
  const t = SURVEY_TEXT[lang];
  return (
    <section className="space-y-4 rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900">
      <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
        {t.results} <span className="font-normal text-zinc-500">({totals.responses} {t.responses})</span>
      </h2>
      {questions.map((q) => {
        const r = totals.questions[q.id];
        if (!r) return null;
        return (
          <div key={q.id} className="space-y-2">
            <p className="text-sm font-medium text-zinc-800 dark:text-zinc-200">{q.text}</p>
            {r.options
              ? q.options.map((o) => {
                  const n = r.options?.[o.id] ?? 0;
                  const pct = r.answered ? Math.round((n / r.answered) * 100) : 0;
                  return (
                    <div key={o.id}>
                      <div className="flex justify-between gap-3 text-xs text-zinc-600 dark:text-zinc-400">
                        <span>{o.label}</span><span className="tabular-nums">{n} · {pct}%</span>
                      </div>
                      <div className="mt-1 h-2 rounded-full bg-zinc-100 dark:bg-zinc-800">
                        <div className="h-2 rounded-full bg-violet-500" style={{ width: `${pct}%` }} />
                      </div>
                    </div>
                  );
                })
              : r.avg === undefined
                ? <p className="text-xs text-zinc-600 dark:text-zinc-400">{r.answered} {t.responses}</p>
                : <p className="text-xs text-zinc-600 dark:text-zinc-400">{t.average}: <b className="tabular-nums">{r.avg == null ? "–" : r.avg.toFixed(2)}</b></p>}
          </div>
        );
      })}
    </section>
  );
}
