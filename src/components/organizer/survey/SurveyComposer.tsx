"use client";

import { cn } from "@/lib/utils";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowDown, ArrowLeft, ArrowUp, BarChart3, Copy, Eye, Loader2, Lock, Plus, Save, Send, Sparkles, Trash2, X } from "lucide-react";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { SurveyForm } from "@/components/survey/SurveyForm";
import {
  isNumberType, isOptionType, MAX_QUESTIONS, MAX_SLIDER_BUTTONS, sliderValues, TEXT_MAX, publishProblems, QUESTION_TYPE_LABEL, QUESTION_TYPES,
  type OptionDef, type QuestionDef, type QuestionType, type SurveyInput, type SurveyStatus,
} from "@/lib/survey/shared";
import { SurveyAiDialog } from "./SurveyAiDialog";
import { SurveyEmailPanel } from "./SurveyEmailPanel";
import { api, btnGhost, btnPrimary, errText, inputCls, PickList, StatusBadge } from "./ui";

type Named = { id: string; name: string };

let seq = 0;
const tmpId = () => `new-${Date.now()}-${seq++}`;
const option = (label = "", weight: number | null = null): OptionDef => ({ id: tmpId(), label, weight });

function blank(type: QuestionType): QuestionDef {
  return {
    id: tmpId(), type, text: "", helpText: null, required: true, weighted: false,
    minSelect: null, maxSelect: null,
    minValue: type === "SLIDER" ? 0 : null, maxValue: type === "SLIDER" ? 10 : null, step: type === "SLIDER" ? 1 : null,
    minLabel: null, maxLabel: null, sliderButtons: false,
    options: type === "BINARY" ? [option("Ya"), option("Tidak")] : isOptionType(type) ? [option(), option()] : [],
  };
}

const EMPTY: SurveyInput = {
  title: "", description: null, type: "SURVEY", anonymous: false, channelEmail: false, channelManager: false, channelParticipant: false, managerCertGate: false, participantCertGate: false,
  stateIds: [], eventIds: [], closesAt: null, questions: [],
};

// <input type="datetime-local"> in Malaysian time (UTC+8, no daylight saving).
const toLocal = (iso: string | null) => (iso ? new Date(new Date(iso).getTime() + 8 * 3_600_000).toISOString().slice(0, 16) : "");
const fromLocal = (v: string) => (v ? new Date(`${v}:00+08:00`).toISOString() : null);

export function SurveyComposer({ initialId, initialStatus, initialResponses, initial, states, events }: {
  initialId: string | null; initialStatus: SurveyStatus; initialResponses: number; initial: SurveyInput | null; states: Named[]; events: Named[];
}) {
  const router = useRouter();
  const [id, setId] = useState(initialId);
  const [status, setStatus] = useState(initialStatus);
  const [saved, setSaved] = useState(initial ?? EMPTY);
  const [s, setS] = useState(initial ?? EMPTY);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [confirm, setConfirm] = useState<"publish" | "close" | null>(null);
  const [preview, setPreview] = useState(false);
  const [ai, setAi] = useState(false);

  const locked = initialResponses > 0; // answers exist: wording only (the server enforces this too)
  const dirty = useMemo(() => JSON.stringify(s) !== JSON.stringify(saved), [s, saved]);
  const problems = useMemo(() => publishProblems(s), [s]);

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const patch = (p: Partial<SurveyInput>) => { setMsg(null); setS((x) => ({ ...x, ...p })); };
  const setQ = (i: number, p: Partial<QuestionDef>) => patch({ questions: s.questions.map((q, j) => (j === i ? { ...q, ...p } : q)) });
  const move = (i: number, d: number) => {
    const qs = [...s.questions];
    [qs[i], qs[i + d]] = [qs[i + d], qs[i]];
    patch({ questions: qs });
  };

  function applyAi(drafted: QuestionDef[], replace: boolean, wording: { title: string; description: string } | null) {
    const questions = drafted.map((q) => ({ ...q, id: tmpId(), options: q.options.map((o) => ({ ...o, id: tmpId() })) }));
    patch({
      questions: replace ? questions : [...s.questions, ...questions],
      ...(wording?.title ? { title: wording.title } : {}),
      ...(wording?.description ? { description: wording.description } : {}),
    });
    setAi(false);
    setMsg({ ok: true, text: `${questions.length} question(s) ${replace ? "replaced the previous ones" : "added"}. Review them, then save.` });
  }

  async function save(stay = false): Promise<string | null> {
    setBusy(true); setMsg(null);
    try {
      if (!id) {
        const { id: newId } = await api<{ id: string }>("/api/v2/organizer/surveys", "POST", s);
        setSaved(s); setId(newId);
        if (!stay) router.replace(`/organizer/survey/create/${newId}`);
        return newId;
      }
      const r = await api<{ survey: SurveyInput; status: SurveyStatus }>(`/api/v2/organizer/surveys/${id}`, "PUT", s);
      setSaved(r.survey); setS(r.survey); setStatus(r.status);
      setMsg({ ok: true, text: "Saved." });
      return id;
    } catch (e) {
      setMsg({ ok: false, text: errText(e) });
      return null;
    } finally {
      setBusy(false);
    }
  }

  async function changeStatus(action: "publish" | "close") {
    const target = action === "publish" && (dirty || !id) ? await save(true) : id;
    if (target) {
      setBusy(true);
      try {
        const r = await api<{ status: SurveyStatus }>(`/api/v2/organizer/surveys/${target}/status`, "POST", { action });
        setStatus(r.status);
        setMsg({ ok: true, text: action === "publish" ? "Published." : "Closed." });
        router.refresh();
      } catch (e) { setMsg({ ok: false, text: errText(e) }); }
      setBusy(false);
    }
    setConfirm(null);
    // A survey first saved by publishing moves to its own page once both are done.
    if (target && !id) router.replace(`/organizer/survey/create/${target}`);
  }

  async function duplicate() {
    setBusy(true);
    try { router.push(`/organizer/survey/create/${(await api<{ id: string }>(`/api/v2/organizer/surveys/${id}/duplicate`, "POST")).id}`); }
    catch (e) { setMsg({ ok: false, text: errText(e) }); setBusy(false); }
  }

  return (
    <div className="mx-auto max-w-4xl space-y-5 p-6 pb-24">
      <Link href="/organizer/survey/create" className="inline-flex items-center gap-1 text-sm text-zinc-500 hover:text-zinc-900">
        <ArrowLeft className="h-4 w-4" />All surveys
      </Link>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <h1 className="text-xl font-bold text-zinc-900">{id ? "Edit survey" : "New survey"}</h1>
          <StatusBadge status={status} />
        </div>
        <div className="flex flex-wrap gap-2">
          {id && <Link href={`/organizer/survey/feedback/${id}`} className={btnGhost}><BarChart3 className="h-4 w-4" />Feedback</Link>}
          <button type="button" className={btnGhost} onClick={() => setPreview(true)} disabled={!s.questions.length}><Eye className="h-4 w-4" />Preview</button>
          <button type="button" className={btnGhost} onClick={() => void save()} disabled={busy || !dirty || !s.title.trim()}>
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}{status === "DRAFT" ? "Save draft" : "Save"}
          </button>
          {status === "PUBLISHED"
            ? <button type="button" className={btnGhost} onClick={() => setConfirm("close")} disabled={busy}><Lock className="h-4 w-4" />Close</button>
            : <button type="button" className={btnPrimary} onClick={() => setConfirm("publish")} disabled={busy || problems.length > 0}>
                <Send className="h-4 w-4" />{status === "CLOSED" ? "Reopen" : "Publish"}
              </button>}
        </div>
      </div>

      {msg && <p role="status" className={`rounded-md px-3 py-2 text-sm ${msg.ok ? "bg-emerald-50 text-emerald-700" : "bg-rose-50 text-rose-700"}`}>{msg.text}</p>}
      {locked && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-md bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <span>
            This survey has {initialResponses.toLocaleString()} response(s). You can correct wording and change the audience, channels and closing
            date; questions, options and weights are locked so the answers stay valid.
          </span>
          <button type="button" className={btnGhost} onClick={() => void duplicate()} disabled={busy}><Copy className="h-4 w-4" />Duplicate to change</button>
        </div>
      )}
      {problems.length > 0 && (s.questions.length > 0 || status !== "DRAFT") && (
        <ul className="list-disc space-y-0.5 rounded-md bg-zinc-100 py-2 pl-8 pr-3 text-xs text-zinc-600">
          {problems.slice(0, 8).map((p) => <li key={p}>{p}</li>)}
        </ul>
      )}

      <Card title="Details">
        <Field label="Title" required>
          <input className={inputCls} value={s.title} maxLength={200} onChange={(e) => patch({ title: e.target.value })} />
        </Field>
        <Field label="Introduction shown to respondents">
          <textarea className={inputCls} rows={3} value={s.description ?? ""} maxLength={5000} onChange={(e) => patch({ description: e.target.value || null })} />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Survey type">
            <select className={inputCls} value={s.type} disabled={locked} onChange={(e) => patch({ type: e.target.value as SurveyInput["type"] })}>
              <option value="SURVEY">Survey — respondents do not see results</option>
              <option value="POLL">Polling — respondents see the totals after answering</option>
            </select>
          </Field>
          <Field label="Closes automatically (optional, Malaysia time)">
            <input type="datetime-local" className={inputCls} value={toLocal(s.closesAt)} onChange={(e) => patch({ closesAt: fromLocal(e.target.value) })} />
          </Field>
        </div>
        <Check checked={s.anonymous} disabled={locked} onChange={(v) => patch({ anonymous: v })}
          label="Anonymous" hint="Answers are stored without any link to the person. Only the fact that they answered is kept, to prevent answering twice. Locked after the first response." />
      </Card>

      <Card title="Distribution">
        <div className="grid gap-3 sm:grid-cols-3">
          <Check checked={s.channelEmail} onChange={(v) => patch({ channelEmail: v })} label="Email" hint="Personal links. Nothing is sent until you press Send below." />
          <div className="space-y-2">
            <Check checked={s.channelManager} onChange={(v) => patch({ channelManager: v, ...(v ? {} : { managerCertGate: false }) })} label="Manager portal" hint="Shown on the dashboard and Surveys page." />
            <div className="pl-6">
              <Check checked={s.managerCertGate} disabled={!s.channelManager} onChange={(v) => patch({ managerCertGate: v })}
                label="Answer survey for the first next cert download" hint="Managers in the audience must answer before their next certificate download, while the survey is open." />
            </div>
          </div>
          <div className="space-y-2">
            <Check checked={s.channelParticipant} onChange={(v) => patch({ channelParticipant: v, ...(v ? {} : { participantCertGate: false }) })} label="Participant portal" hint="Shown on the dashboard and Kaji Selidik page." />
            <div className="pl-6">
              <Check checked={s.participantCertGate} disabled={!s.channelParticipant} onChange={(v) => patch({ participantCertGate: v })}
                label="Answer survey for the first next cert download" hint="Participants in the audience must answer before their next certificate download, while the survey is open." />
            </div>
          </div>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <PickList label="States" allLabel="All states" items={states} value={s.stateIds} onChange={(v) => patch({ stateIds: v })} />
          <PickList label="Events" allLabel="All events" items={events} value={s.eventIds} onChange={(v) => patch({ eventIds: v })} />
        </div>
        <p className="text-xs text-zinc-500">
          The audience applies to every channel. By event: participants with a team or entry in it, and managers of contingents taking part.
          Each person can answer once, whichever channel they use.
        </p>
      </Card>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-semibold text-zinc-900">Questions</h2>
        {!locked && <button type="button" className={btnGhost} onClick={() => setAi(true)}><Sparkles className="h-4 w-4 text-violet-600" />AI helper</button>}
      </div>
      {s.questions.map((q, i) => (
        <QuestionEditor
          key={q.id} q={q} index={i} count={s.questions.length} locked={locked}
          onChange={(p) => setQ(i, p)} onMove={(d) => move(i, d)}
          onRemove={() => patch({ questions: s.questions.filter((_, j) => j !== i) })}
          onCopy={() => patch({ questions: s.questions.flatMap((x, j) => (j === i ? [x, { ...x, id: tmpId(), options: x.options.map((o) => ({ ...o, id: tmpId() })) }] : [x])) })}
        />
      ))}
      {!locked && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-dashed border-zinc-300 p-4">
          <span className="text-sm text-zinc-500">Add question:</span>
          {QUESTION_TYPES.map((t) => (
            <button key={t} type="button" className={btnGhost} onClick={() => patch({ questions: [...s.questions, blank(t)] })}>
              <Plus className="h-4 w-4" />{QUESTION_TYPE_LABEL[t]}
            </button>
          ))}
        </div>
      )}

      {id && s.channelEmail && <SurveyEmailPanel id={id} published={status === "PUBLISHED"} dirty={dirty} states={states} events={events} />}

      {ai && <SurveyAiDialog survey={s} room={Math.max(0, MAX_QUESTIONS - s.questions.length)} onClose={() => setAi(false)} onApply={applyAi} />}
      <ConfirmDialog
        open={confirm !== null} onOpenChange={(o) => { if (!o) setConfirm(null); }} loading={busy} destructive={false} cancelLabel="Cancel"
        title={confirm === "close" ? "Close this survey?" : status === "CLOSED" ? "Reopen this survey?" : "Publish this survey?"}
        description={confirm === "close"
          ? "Nobody can answer until you reopen it. Collected responses are kept."
          : `${[s.channelManager && "managers", s.channelParticipant && "participants"].filter(Boolean).join(" and ") || "No portal users"} will see it immediately in their portal${s.stateIds.length || s.eventIds.length ? ", within the chosen audience" : ""}. No email is sent by publishing.`}
        confirmLabel={confirm === "close" ? "Close" : status === "CLOSED" ? "Reopen" : "Publish"}
        onConfirm={() => changeStatus(confirm ?? "publish")}
      />
      <Dialog open={preview} onOpenChange={setPreview}>
        <DialogContent className="max-h-[85vh] max-w-2xl overflow-y-auto p-6">
          <DialogHeader><DialogTitle>Preview — nothing is recorded</DialogTitle></DialogHeader>
          <SurveyForm
            lang="ms" preview endpoint=""
            survey={{ id: "preview", title: s.title || "Untitled", description: s.description, type: s.type, anonymous: s.anonymous, closesAt: s.closesAt, open: true, responded: false, totals: null, questions: s.questions }}
          />
        </DialogContent>
      </Dialog>
    </div>
  );
}

function QuestionEditor({ q, index, count, locked, onChange, onMove, onRemove, onCopy }: {
  q: QuestionDef; index: number; count: number; locked: boolean;
  onChange: (p: Partial<QuestionDef>) => void; onMove: (d: number) => void; onRemove: () => void; onCopy: () => void;
}) {
  const choice = isOptionType(q.type);
  const setO = (i: number, p: Partial<OptionDef>) => onChange({ options: q.options.map((o, j) => (j === i ? { ...o, ...p } : o)) });
  const moveO = (i: number, d: number) => {
    const os = [...q.options];
    [os[i], os[i + d]] = [os[i + d], os[i]];
    onChange({ options: os });
  };
  function changeType(type: QuestionType) {
    const b = blank(type);
    // Keep what carries over: wording always, options between option types.
    const options = isOptionType(type) && choice
      ? type === "BINARY" ? [...q.options, ...b.options].slice(0, 2) : q.options
      : b.options;
    onChange({ ...b, id: q.id, text: q.text, helpText: q.helpText, required: q.required, weighted: isOptionType(type) && q.weighted, options });
  }

  return (
    <div className="space-y-4 rounded-lg border bg-white p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-3">
          <span className="text-sm font-semibold text-zinc-500">Question {index + 1}</span>
          <select aria-label="Question type" className={cn(inputCls, "w-auto")} value={q.type} disabled={locked} onChange={(e) => changeType(e.target.value as QuestionType)}>
            {QUESTION_TYPES.map((t) => <option key={t} value={t}>{QUESTION_TYPE_LABEL[t]}</option>)}
          </select>
        </div>
        {!locked && (
          <div className="flex gap-1">
            <Icon title="Move up" icon={ArrowUp} disabled={index === 0} onClick={() => onMove(-1)} />
            <Icon title="Move down" icon={ArrowDown} disabled={index === count - 1} onClick={() => onMove(1)} />
            <Icon title="Copy question" icon={Copy} onClick={onCopy} />
            <Icon title="Remove question" icon={Trash2} onClick={onRemove} />
          </div>
        )}
      </div>
      <Field label="Question" required>
        <input className={inputCls} value={q.text} maxLength={1000} onChange={(e) => onChange({ text: e.target.value })} />
      </Field>
      <Field label="Help text (optional)">
        <input className={inputCls} value={q.helpText ?? ""} maxLength={1000} onChange={(e) => onChange({ helpText: e.target.value || null })} />
      </Field>
      <div className="flex flex-wrap gap-6">
        <Check checked={q.required} disabled={locked} onChange={(v) => onChange({ required: v })} label="Required" />
        {choice && (
          <Check checked={q.weighted} disabled={locked} label="Weighing values"
            onChange={(v) => onChange({ weighted: v, options: q.options.map((o, i) => ({ ...o, weight: v ? o.weight ?? i + 1 : null })) })} />
        )}
      </div>

      {choice && (
        <div className="space-y-2">
          <p className="text-xs font-medium text-zinc-500">Options{q.weighted && " and weights, e.g. Poor (1), Good (3), Excellent (5). Respondents do not see the weights."}</p>
          {q.options.map((o, i) => (
            <div key={o.id} className="flex items-center gap-2">
              <input aria-label={`Option ${i + 1}`} placeholder={`Option ${i + 1}`} className={cn(inputCls, "min-w-0")} value={o.label} maxLength={300} onChange={(e) => setO(i, { label: e.target.value })} />
              {q.weighted && <NumInput label={`Weight of option ${i + 1}`} className="w-24 shrink-0" value={o.weight} disabled={locked} onChange={(v) => setO(i, { weight: v })} />}
              {!locked && (
                <>
                  <Icon title="Move option up" icon={ArrowUp} disabled={i === 0} onClick={() => moveO(i, -1)} />
                  <Icon title="Move option down" icon={ArrowDown} disabled={i === q.options.length - 1} onClick={() => moveO(i, 1)} />
                  {q.type !== "BINARY" && <Icon title="Remove option" icon={X} disabled={q.options.length <= 2} onClick={() => onChange({ options: q.options.filter((_, j) => j !== i) })} />}
                </>
              )}
            </div>
          ))}
          {!locked && q.type !== "BINARY" && q.options.length < 50 && (
            <button type="button" className="inline-flex items-center gap-1 text-sm text-violet-600 hover:underline"
              onClick={() => onChange({ options: [...q.options, option("", q.weighted ? q.options.length + 1 : null)] })}>
              <Plus className="h-4 w-4" />Add option
            </button>
          )}
        </div>
      )}
      {q.type === "MULTIPLE" && (
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Minimum selections (optional)"><NumInput label="Minimum selections" value={q.minSelect} disabled={locked} onChange={(v) => onChange({ minSelect: v })} /></Field>
          <Field label="Maximum selections (optional)"><NumInput label="Maximum selections" value={q.maxSelect} disabled={locked} onChange={(v) => onChange({ maxSelect: v })} /></Field>
        </div>
      )}
      {q.type === "TEXT" && (
        <p className="text-xs text-zinc-500">Respondents type their own answer, up to {TEXT_MAX.toLocaleString()} characters. Feedback lists the latest answers; all of them are in Individual responses and the CSV.</p>
      )}
      {isNumberType(q.type) && (
        <div key={q.type} className="grid gap-3 sm:grid-cols-3">
          <Field label={q.type === "SLIDER" ? "Minimum" : "Minimum (optional)"}><NumInput label="Minimum" value={q.minValue} disabled={locked} onChange={(v) => onChange({ minValue: v })} /></Field>
          <Field label={q.type === "SLIDER" ? "Maximum" : "Maximum (optional)"}><NumInput label="Maximum" value={q.maxValue} disabled={locked} onChange={(v) => onChange({ maxValue: v })} /></Field>
          {q.type === "SLIDER"
            ? <Field label="Step"><NumInput label="Step" value={q.step} disabled={locked} onChange={(v) => onChange({ step: v })} /></Field>
            : <div className="self-end pb-2"><Check checked={q.step === 1} disabled={locked} onChange={(v) => onChange({ step: v ? 1 : null })} label="Whole numbers only" /></div>}
        </div>
      )}
      {q.type === "SLIDER" && (
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Label at minimum (optional)"><input className={inputCls} value={q.minLabel ?? ""} maxLength={100} onChange={(e) => onChange({ minLabel: e.target.value || null })} /></Field>
          <Field label="Label at maximum (optional)"><input className={inputCls} value={q.maxLabel ?? ""} maxLength={100} onChange={(e) => onChange({ maxLabel: e.target.value || null })} /></Field>
        </div>
      )}
      {q.type === "SLIDER" && <SliderDisplay q={q} onChange={onChange} />}
    </div>
  );
}

/** Keeps what is typed ("-", "1.") while reporting a number or null. */
function NumInput({ value, onChange, label, className = "", disabled }: {
  value: number | null; onChange: (v: number | null) => void; label: string; className?: string; disabled?: boolean;
}) {
  return (
    <input type="number" step="any" aria-label={label} disabled={disabled} className={cn(inputCls, className)}
      defaultValue={value ?? ""} key={disabled ? `d-${value}` : undefined}
      onChange={(e) => { const n = e.target.value === "" ? null : Number(e.target.value); onChange(n !== null && Number.isFinite(n) ? n : null); }} />
  );
}

const Card = ({ title, children }: { title: string; children: React.ReactNode }) => (
  <section className="space-y-4 rounded-lg border bg-white p-5"><h2 className="text-base font-semibold text-zinc-900">{title}</h2>{children}</section>
);
const Field = ({ label, required, children }: { label: string; required?: boolean; children: React.ReactNode }) => (
  <label className="block"><span className="mb-1 block text-xs font-medium text-zinc-500">{label}{required && <span className="text-rose-500"> *</span>}</span>{children}</label>
);
/** Slider or a row of toggle buttons. Presentation only, so it stays editable after responses arrive. */
function SliderDisplay({ q, onChange }: { q: QuestionDef; onChange: (patch: Partial<QuestionDef>) => void }) {
  const count = q.minValue !== null && q.maxValue !== null && q.step ? sliderValues(q.minValue, q.maxValue, q.step).length : 0;
  const tooMany = count > MAX_SLIDER_BUTTONS;
  const choices = [{ v: false, label: "Slider" }, { v: true, label: "Toggle buttons" }] as const;
  return (
    <div>
      <span className="mb-1 block text-xs font-medium text-zinc-500">Display</span>
      <div role="radiogroup" aria-label="Display" className="inline-flex rounded-lg border border-zinc-300 p-0.5">
        {choices.map((c) => (
          <button key={c.label} type="button" role="radio" aria-checked={q.sliderButtons === c.v}
            onClick={() => onChange({ sliderButtons: c.v })}
            className={cn("rounded-md px-3 py-1.5 text-sm font-medium",
              q.sliderButtons === c.v ? "bg-violet-600 text-white" : "text-zinc-600 hover:bg-zinc-100")}>
            {c.label}
          </button>
        ))}
      </div>
      <p className={cn("mt-1 text-xs", q.sliderButtons && tooMany ? "text-rose-600" : "text-zinc-500")}>
        {q.sliderButtons
          ? tooMany
            ? `${count} values is too many for buttons (at most ${MAX_SLIDER_BUTTONS}). Use a larger step or the slider.`
            : `One button per value${count ? ` (${count})` : ""}, side by side. Suits short scales such as 1–5.`
          : "Respondents drag a slider between the minimum and maximum."}
      </p>
    </div>
  );
}

const Check = ({ checked, onChange, label, hint, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: string; hint?: string; disabled?: boolean }) => (
  <label className={`flex items-start gap-2 text-sm ${disabled ? "text-zinc-400" : "text-zinc-800"}`}>
    <input type="checkbox" className="mt-0.5 h-4 w-4 accent-violet-600" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
    <span>{label}{hint && <span className="block text-xs text-zinc-500">{hint}</span>}</span>
  </label>
);
const Icon = ({ title, icon: I, onClick, disabled }: { title: string; icon: React.ElementType; onClick: () => void; disabled?: boolean }) => (
  <button type="button" title={title} aria-label={title} onClick={onClick} disabled={disabled}
    className="rounded-md p-1.5 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-900 disabled:opacity-30"><I className="h-4 w-4" /></button>
);
