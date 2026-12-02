"use client";

import { cn } from "@/lib/utils";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Download, EyeOff, Loader2, Pencil } from "lucide-react";
import { CHANNEL_LABEL, isOptionType, QUESTION_TYPE_LABEL, type QuestionDef, type SurveyChannel, type SurveyStatus } from "@/lib/survey/shared";
import type { QuestionStats } from "@/lib/survey/stats";
import type { ResponseRow } from "@/lib/survey/responses";
import { api, btnGhost, errText, fmt, inputCls, StatusBadge } from "./ui";

type Results = {
  survey: { id: string; title: string; type: string; status: SurveyStatus; anonymous: boolean };
  questions: QuestionDef[];
  stats: QuestionStats[];
  email: { queued: number; sent: number; failed: number; responded: number };
  breakdown: { respondentType: string; channel: SurveyChannel; count: number }[];
};
type Page = { rows: ResponseRow[]; total: number; page: number; pageSize: number };

const n = (v: number) => v.toLocaleString();
const d = (v: number) => (Number.isInteger(v) ? String(v) : v.toFixed(2));

export function SurveyFeedbackClient({ id }: { id: string }) {
  const base = `/api/v2/organizer/surveys/${id}`;
  const [type, setType] = useState("");
  const [channel, setChannel] = useState("");
  const [data, setData] = useState<Results | null>(null);
  const [error, setError] = useState("");
  const query = new URLSearchParams({ ...(type && { type }), ...(channel && { channel }) }).toString();

  useEffect(() => {
    let live = true;
    api<Results>(`${base}/results?${query}`)
      .then((r) => { if (live) { setData(r); setError(""); } })
      .catch((e) => { if (live) setError(errText(e)); });
    return () => { live = false; };
  }, [base, query]);

  if (!data) return <p className="flex items-center gap-2 p-6 text-sm text-zinc-500">{error || <><Loader2 className="h-4 w-4 animate-spin" />Loading…</>}</p>;

  const { survey, breakdown, email } = data;
  const total = breakdown.reduce((s, b) => s + b.count, 0);
  const by = (f: (b: Results["breakdown"][number]) => boolean) => breakdown.filter(f).reduce((s, b) => s + b.count, 0);
  const shown = by((b) => (!type || b.respondentType === type) && (!channel || b.channel === channel));

  return (
    <div className="mx-auto max-w-5xl space-y-5 p-6 pb-16">
      <Link href="/organizer/survey/feedback" className="inline-flex items-center gap-1 text-sm text-zinc-500 hover:text-zinc-900"><ArrowLeft className="h-4 w-4" />All feedback</Link>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-zinc-900">{survey.title}</h1>
          <p className="mt-1 flex items-center gap-2 text-sm text-zinc-500">
            <StatusBadge status={survey.status} />{survey.type === "POLL" ? "Poll" : "Survey"}
            {survey.anonymous && <span className="inline-flex items-center gap-1"><EyeOff className="h-3.5 w-3.5" />Anonymous</span>}
          </p>
        </div>
        <div className="flex gap-2">
          <Link href={`/organizer/survey/create/${id}`} className={btnGhost}><Pencil className="h-4 w-4" />Edit</Link>
          <a href={`${base}/export?${query}`} className={btnGhost}><Download className="h-4 w-4" />CSV</a>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Tile label="Responses" value={n(total)} />
        <Tile label="Managers" value={n(by((b) => b.respondentType === "MANAGER"))} />
        <Tile label="Participants" value={n(by((b) => b.respondentType === "PARTICIPANT"))} />
        <Tile label="Emailed people who answered" value={email.sent ? `${n(email.responded)} of ${n(email.sent)}` : "—"} hint={email.sent ? `${Math.round((email.responded / email.sent) * 100)}% response rate` : "No email sent"} />
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <select aria-label="Respondent group" className={cn(inputCls, "w-auto")} value={type} onChange={(e) => setType(e.target.value)}>
          <option value="">All respondents</option><option value="MANAGER">Managers</option><option value="PARTICIPANT">Participants</option>
        </select>
        <select aria-label="Channel" className={cn(inputCls, "w-auto")} value={channel} onChange={(e) => setChannel(e.target.value)}>
          <option value="">All channels</option>
          {(Object.keys(CHANNEL_LABEL) as SurveyChannel[]).map((c) => <option key={c} value={c}>{CHANNEL_LABEL[c]}</option>)}
        </select>
        <span className="text-sm text-zinc-500">{n(shown)} response(s)</span>
        {error && <span className="text-sm text-rose-600">{error}</span>}
      </div>

      {data.questions.map((q, i) => <QuestionResult key={q.id} q={q} index={i} s={data.stats[i]} />)}
      {total > 0 && <Responses key={query} base={base} query={query} questions={data.questions} anonymous={survey.anonymous} />}
    </div>
  );
}

const Tile = ({ label, value, hint }: { label: string; value: string; hint?: string }) => (
  <div className="rounded-lg border bg-white p-4">
    <p className="text-xs text-zinc-500">{label}</p>
    <p className="mt-1 text-2xl font-semibold text-zinc-900">{value}</p>
    {hint && <p className="text-xs text-zinc-500">{hint}</p>}
  </div>
);

function QuestionResult({ q, index, s }: { q: QuestionDef; index: number; s: QuestionStats }) {
  const top = s.number ? Math.max(1, ...s.number.buckets.map((b) => b.count)) : 1;
  return (
    <section className="space-y-3 rounded-lg border bg-white p-5">
      <div>
        <h2 className="text-sm font-semibold text-zinc-900">{index + 1}. {q.text}</h2>
        <p className="text-xs text-zinc-500">{QUESTION_TYPE_LABEL[q.type]} · {n(s.answered)} answered{q.type === "MULTIPLE" && " · percentages are of respondents and can exceed 100% in total"}</p>
      </div>
      {isOptionType(q.type) && (
        <div className="space-y-2">
          {s.options.map((o) => (
            <div key={o.id}>
              <div className="flex justify-between gap-4 text-sm text-zinc-700">
                <span>{o.label}{o.weight !== null && <span className="text-zinc-400"> ({d(o.weight)})</span>}</span>
                <span className="tabular-nums">{n(o.count)} · {o.percent.toFixed(1)}%</span>
              </div>
              <div className="mt-1 h-2.5 rounded bg-zinc-100"><div className="h-2.5 rounded bg-violet-500" style={{ width: `${o.percent}%` }} /></div>
            </div>
          ))}
        </div>
      )}
      {s.weightedAvg !== null && (
        <p className="text-sm text-zinc-700">
          {q.type === "MULTIPLE" ? "Average total weight per respondent" : "Weighted average"}: <b className="text-zinc-900">{s.weightedAvg.toFixed(2)}</b>
          {s.maxWeight !== null && <span className="text-zinc-500"> (highest possible {d(s.maxWeight)})</span>}
        </p>
      )}
      {s.number && (
        <>
          <dl className="flex flex-wrap gap-x-8 gap-y-2 text-sm">
            {([["Average", s.number.avg.toFixed(2)], ["Median", d(s.number.median)], ["Lowest", d(s.number.min)], ["Highest", d(s.number.max)]] as const).map(([k, v]) => (
              <div key={k}><dt className="text-xs text-zinc-500">{k}</dt><dd className="font-semibold text-zinc-900">{v}</dd></div>
            ))}
          </dl>
          <div className="space-y-1">
            {s.number.buckets.map((b, i) => (
              <div key={i} className="flex items-center gap-3 text-xs text-zinc-600">
                <span className="w-28 shrink-0 text-right tabular-nums">{b.from === b.to ? d(b.from) : `${d(b.from)} – ${d(b.to)}`}</span>
                <div className="h-3 flex-1 rounded bg-zinc-100"><div className="h-3 rounded bg-violet-500" style={{ width: `${(b.count / top) * 100}%` }} /></div>
                <span className="w-12 tabular-nums">{n(b.count)}</span>
              </div>
            ))}
          </div>
        </>
      )}
      {q.type === "TEXT" && s.texts.length > 0 && (
        <div className="space-y-2">
          <p className="text-xs font-medium text-zinc-500">
            Latest {s.texts.length === s.answered ? "" : `${s.texts.length} of ${n(s.answered)} `}answers{s.texts.length < s.answered && " (all are in Individual responses and the CSV)"}
          </p>
          <ul className="space-y-2">
            {s.texts.map((t, i) => (
              <li key={i} className="whitespace-pre-line break-words rounded-md bg-zinc-50 px-3 py-2 text-sm text-zinc-800">{t}</li>
            ))}
          </ul>
        </div>
      )}
      {s.answered === 0 && <p className="text-sm text-zinc-400">No answers yet.</p>}
    </section>
  );
}

function Responses({ base, query, questions, anonymous }: { base: string; query: string; questions: QuestionDef[]; anonymous: boolean }) {
  const [page, setPage] = useState(1);
  const [q, setQ] = useState("");
  const [search, setSearch] = useState("");
  const [data, setData] = useState<Page | null>(null);
  const [error, setError] = useState("");
  const [open, setOpen] = useState<string | null>(null);

  const load = useCallback(async () => {
    const p = new URLSearchParams(query);
    p.set("page", String(page));
    if (search) p.set("q", search);
    return api<Page>(`${base}/responses?${p}`);
  }, [base, query, page, search]);
  useEffect(() => {
    let live = true;
    load().then((r) => { if (live) { setData(r); setError(""); } }).catch((e) => { if (live) setError(errText(e)); });
    return () => { live = false; };
  }, [load]);

  const answerText = (def: QuestionDef, r: ResponseRow) => {
    const a = r.answers[def.id];
    if (!a) return "—";
    if (def.type === "TEXT") return a.text ?? "—";
    return isOptionType(def.type) ? def.options.filter((o) => a.optionIds.includes(o.id)).map((o) => o.label).join(", ") : a.number === null ? "—" : d(a.number);
  };
  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;

  return (
    <section className="rounded-lg border bg-white">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b px-5 py-3">
        <h2 className="text-sm font-semibold text-zinc-900">Individual responses</h2>
        {anonymous
          ? <span className="text-xs text-zinc-500">Anonymous: no names are stored with the answers.</span>
          : <form onSubmit={(e) => { e.preventDefault(); setPage(1); setSearch(q.trim()); }}>
              <input className={cn(inputCls, "w-56")} placeholder="Search name, then Enter" aria-label="Search name" value={q} onChange={(e) => setQ(e.target.value)} />
            </form>}
      </div>
      {error && <p className="px-5 py-3 text-sm text-rose-600">{error}</p>}
      <ul className="divide-y">
        {data?.rows.map((r, i) => (
          <li key={r.id}>
            <button type="button" aria-expanded={open === r.id} onClick={() => setOpen(open === r.id ? null : r.id)}
              className="flex w-full flex-wrap items-center justify-between gap-x-4 px-5 py-2.5 text-left text-sm hover:bg-zinc-50">
              <span className="font-medium text-zinc-900">
                {anonymous ? `Response ${(data.page - 1) * data.pageSize + i + 1}` : r.name ?? "(no name)"}
                {r.contingent && <span className="ml-2 font-normal text-zinc-500">{r.contingent}</span>}
              </span>
              <span className="text-xs text-zinc-500">
                {r.respondentType === "MANAGER" ? "Manager" : "Participant"} · {CHANNEL_LABEL[r.channel as SurveyChannel]} · {anonymous ? r.submittedAt.slice(0, 10) : fmt(r.submittedAt)}
              </span>
            </button>
            {open === r.id && (
              <dl className="space-y-2 bg-zinc-50 px-5 py-3 text-sm">
                {questions.map((def, j) => (
                  <div key={def.id}><dt className="text-xs text-zinc-500">{j + 1}. {def.text}</dt><dd className="whitespace-pre-line break-words text-zinc-900">{answerText(def, r)}</dd></div>
                ))}
              </dl>
            )}
          </li>
        ))}
      </ul>
      {data && data.total === 0 && <p className="px-5 py-4 text-sm text-zinc-500">No responses match.</p>}
      {pages > 1 && (
        <div className="flex items-center justify-between border-t px-5 py-3 text-sm text-zinc-500">
          <button type="button" className={btnGhost} disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</button>
          <span>Page {page} of {n(pages)}</span>
          <button type="button" className={btnGhost} disabled={page >= pages} onClick={() => setPage(page + 1)}>Next</button>
        </div>
      )}
    </section>
  );
}
