"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight, Copy, Eye, FileSearch, Link2, Loader2, Pencil, Play, Plus, Trash2, CheckCircle2, AlertTriangle, X, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { GENERATOR_GROUP_COOKIE } from "./generatorCookie";
import { PregenLinkDialog } from "./PregenLinkDialog";
import { GeneratorSampleDialog } from "./GeneratorSampleDialog";
import { GeneralParticipationSection } from "./GeneralParticipationSection";
import { RegenerateByRequestDialog } from "./RegenerateByRequestDialog";
import { CARD_PRESETS, cardColors, cardStyle, isHexColor } from "./generatorCardStyle";

// Certificates → Generator. A generator = template + recipient data
// (event participants / event winners / all registered / custom) + settings.
// "Jana" issues certificate rows in batches with visible progress; re-running
// skips recipients already issued for the template.

type Template = { id: string; name: string; targetType: string; season: { name: string } };
type EventOpt = { id: string; name: string; slug: string; scope: string };
type Job = {
  id: string; templateId: string; templateName: string; templateType: string | null; source: Source; status: string;
  total: number; created: number; skipped: number; error: string | null;
  createdBy: string | null; createdAt: string; completedAt: string | null; eventName: string | null;
  config: { label?: string; cardColor?: string; eventId?: string; eventIds?: string[]; onePerCompetition?: boolean; eventRules?: Record<string, EventRule>; competitionCodes?: string[]; attendedOnly?: boolean; rankFrom?: number; rankTo?: number;
            verifiedOnly?: boolean; contingentType?: string; eventNameOverride?: string; rowCount?: number;
            resultsBy?: ResultsBy; rankByGrade?: boolean; rankByGradeCodes?: string[];
            distributionLevel?: DistLevel };
};
type ResultsBy = "CONFIG" | "NATIONAL" | "STATE" | "INTERNATIONAL";
type Acceptance = "ACCEPTED" | "NOT_REJECTED" | "NONE";
type WalkInRule = "NONE" | "CONFIRMED" | "NOT_REJECTED";
type EventRule = { acceptance?: Acceptance; attendedOnly?: boolean; walkIn?: WalkInRule; eventName?: string };
type Comp = { code: string; name: string; walkIn?: boolean };
/** Mirrors defaultAcceptance in lib/certificates/generator.ts. */
const defaultAcceptance = (scope: string): Acceptance => scope.startsWith("ONLINE") ? "NOT_REJECTED" : "ACCEPTED";
const RESULTS_BY_LABEL: Record<ResultsBy, string> = {
  CONFIG: "Ikut konfigurasi keputusan", STATE: "State (ikut negeri)",
  NATIONAL: "National (kebangsaan)", INTERNATIONAL: "International (antarabangsa)",
};
const RESULTS_BY_SHORT: Record<ResultsBy, string> = {
  CONFIG: "Keputusan ikut konfigurasi", STATE: "Keputusan ikut negeri",
  NATIONAL: "Keputusan kebangsaan", INTERNATIONAL: "Keputusan antarabangsa",
};
type Source = "EVENT_PARTICIPANTS" | "EVENT_WINNERS" | "EVENT_WINNERS_TRAINERS" | "EVENT_WINNERS_SCHOOLS" | "EVENT_WINNERS_PREGEN" | "CONTINGENT_PARTICIPATION" | "ALL_REGISTERED" | "TRAINERS" | "MANAGERS" | "CUSTOM" | "GENERAL";
type DistLevel = "NONE" | "SCHOOL" | "STATE" | "NATIONAL";
const DIST_LABEL: Record<DistLevel, string> = {
  NONE: "Tiada", SCHOOL: "Peringkat Sekolah", STATE: "Peringkat Negeri", NATIONAL: "Peringkat Kebangsaan",
};

const API = "/api/v2/organizer/certificates/generator";
const SOURCE_LABEL: Record<Source, string> = {
  EVENT_PARTICIPANTS: "Peserta Acara",
  CONTINGENT_PARTICIPATION: "Penyertaan Kontinjen",
  EVENT_WINNERS:      "Pencapaian Acara",
  EVENT_WINNERS_TRAINERS: "Pencapaian Acara (Jurulatih)",
  EVENT_WINNERS_SCHOOLS:  "Pencapaian Acara (Sekolah)",
  EVENT_WINNERS_PREGEN: "Pencapaian Acara (pra-acara)",
  ALL_REGISTERED:     "Semua Berdaftar",
  TRAINERS:           "Jurulatih",
  MANAGERS:           "Pengurus Kontinjen",
  CUSTOM:             "Custom",
  GENERAL:            "Penyertaan Umum",
};
/** Pencapaian Acara from the results: winners, their teams' trainers, or their schools / contingents. */
const RESULT_WINNERS: Source[] = ["EVENT_WINNERS", "EVENT_WINNERS_TRAINERS", "EVENT_WINNERS_SCHOOLS"];
/** Penyertaan from the events' counted teams: each participant, or each contingent. */
const PARTICIPATION: Source[] = ["EVENT_PARTICIPANTS"];
const CONTINGENT_TYPES = [["", "Semua kontinjen"], ["SCHOOL", "Sekolah"], ["HIGHER", "IPT"], ["INDEPENDENT", "Bebas"], ["INTERNATIONAL", "Antarabangsa"]];
const CUSTOM_COLUMNS = ["nama", "ic", "kontingen", "sekolah", "negeri", "pasukan", "pertandingan", "kod", "anugerah", "kedudukan"];
const fmt = (n: number) => n.toLocaleString();

export type GroupBy = "none" | "event" | "type" | "template";
const GROUP_BY: { key: GroupBy; label: string }[] = [
  { key: "none", label: "Tiada" }, { key: "event", label: "Acara" },
  { key: "type", label: "Jenis Templat" }, { key: "template", label: "Templat" },
];
const TYPE_LABEL: Record<string, string> = {
  GENERAL: "Umum", EVENT_PARTICIPANT: "Penyertaan Acara", EVENT_WINNER: "Pencapaian Acara",
  NON_CONTEST_PARTICIPANT: "Penyertaan Bukan Pertandingan", QUIZ_PARTICIPANT: "Penyertaan Kuiz",
  QUIZ_WINNER: "Pencapaian Kuiz", TRAINER: "Jurulatih", CONTINGENT: "Kontinjen", SCHOOL_WINNER: "Pencapaian Sekolah",
};

/** Jobs grouped under headings, in order of each group's newest job. */
function groupJobs(jobs: Job[], by: GroupBy): { key: string; label: string; jobs: Job[] }[] {
  if (by === "none") return [{ key: "all", label: "", jobs }];
  const groups = new Map<string, { key: string; label: string; jobs: Job[] }>();
  for (const j of jobs) {
    const [key, label] =
      by === "event"    ? [(j.config.eventIds ?? [j.config.eventId ?? "-"]).join(","), j.eventName ?? (j.config.eventNameOverride ? `"${j.config.eventNameOverride}"` : "Tanpa acara")]
      : by === "type"   ? [j.templateType ?? "-", TYPE_LABEL[j.templateType ?? ""] ?? j.templateType ?? "Tidak diketahui"]
      :                   [j.templateId, j.templateName];
    const g = groups.get(key) ?? { key, label, jobs: [] };
    g.jobs.push(j);
    groups.set(key, g);
  }
  return [...groups.values()];
}

async function call<T>(url: string, init?: RequestInit): Promise<T> {
  const r = await fetch(url, { cache: "no-store", ...init, headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) } });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error ?? `Gagal (${r.status})`);
  return j as T;
}

/** CSV / tab-separated paste → custom rows. First line may be a header with CUSTOM_COLUMNS names. */
function parseCustom(text: string) {
  const lines = text.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  if (!lines.length) return [];
  const split = (l: string) => (l.includes("\t") ? l.split("\t") : l.split(",")).map(c => c.trim().replace(/^"|"$/g, ""));
  const first = split(lines[0]).map(c => c.toLowerCase());
  const hasHeader = first.includes("nama") || first.includes("name");
  const cols = hasHeader ? first.map(c => (c === "name" ? "nama" : c)) : CUSTOM_COLUMNS;
  return (hasHeader ? lines.slice(1) : lines).map(l => {
    const v = split(l);
    const get = (k: string) => { const i = cols.indexOf(k); return i >= 0 ? v[i] || undefined : undefined; };
    const rank = Number(get("kedudukan"));
    return {
      name: get("nama") ?? "", ic: get("ic"), contingent: get("kontingen"), school: get("sekolah"), state: get("negeri"),
      team: get("pasukan"), competition: get("pertandingan"), competitionCode: get("kod"), award: get("anugerah"),
      rank: Number.isFinite(rank) && rank > 0 ? rank : null,
    };
  }).filter(r => r.name);
}

function describe(j: Job, withResultsBy = true) {
  const c = j.config;
  const parts: string[] = [];
  if (j.eventName) parts.push(j.eventName);
  if (RESULT_WINNERS.includes(j.source) || j.source === "EVENT_WINNERS_PREGEN") {
    if (withResultsBy) parts.push(RESULTS_BY_SHORT[c.resultsBy ?? "NATIONAL"]);
    if (c.rankByGrade) parts.push(`Ikut darjah/tingkatan: ${c.rankByGradeCodes?.length ? c.rankByGradeCodes.join(", ") : "semua pertandingan"}`);
    parts.push(`Kedudukan ${c.rankFrom ?? 1} – ${c.rankTo ?? 3}${c.verifiedOnly === false ? " · termasuk belum disahkan" : ""}`);
  }
  if (RESULT_WINNERS.includes(j.source) || j.source === "EVENT_WINNERS_PREGEN") {
    const ids = c.eventIds?.length ? c.eventIds : c.eventId ? [c.eventId] : [];
    const walk = ids.filter(id => (c.eventRules?.[id]?.walkIn ?? "NONE") !== "NONE").length;
    const noReg = ids.filter(id => c.eventRules?.[id]?.acceptance === "NONE").length;
    if (walk) parts.push(ids.length <= 1 ? (noReg ? "Walk-in sahaja" : "Termasuk walk-in") : `Walk-in: ${walk}/${ids.length} acara`);
    else if (noReg) parts.push("Tiada pertandingan");
  }
  if (PARTICIPATION.includes(j.source)) {
    const ids = c.eventIds?.length ? c.eventIds : c.eventId ? [c.eventId] : [];
    const rules = ids.map(id => c.eventRules?.[id]);
    const att = rules.filter(r => r ? r.attendedOnly && r.acceptance !== "NONE" : c.attendedOnly).length;
    const notRej = rules.filter(r => r?.acceptance === "NOT_REJECTED").length;
    const walk = rules.filter(r => r?.walkIn && r.walkIn !== "NONE").length;
    const noReg = rules.filter(r => r?.acceptance === "NONE").length;
    if (walk) parts.push(ids.length <= 1 ? "Termasuk walk-in" : `Walk-in: ${walk}/${ids.length} acara`);
    if (noReg) parts.push(ids.length <= 1 ? "Tanpa pertandingan berdaftar" : `Tanpa pertandingan berdaftar: ${noReg}/${ids.length} acara`);
    if (ids.length <= 1) {
      if (att) parts.push("Hadir sahaja");
      if (notRej) parts.push("Semua kecuali ditolak");
    } else {
      if (att) parts.push(att === ids.length ? "Hadir sahaja" : `Hadir sahaja: ${att}/${ids.length} acara`);
      if (notRej) parts.push(`Semua kecuali ditolak: ${notRej}/${ids.length} acara`);
    }
  }
  if (c.competitionCodes?.length) parts.push(`${c.competitionCodes.length} pertandingan`);
  if (j.source === "ALL_REGISTERED") parts.push(CONTINGENT_TYPES.find(t => t[0] === (c.contingentType ?? ""))?.[1] ?? "");
  if (j.source === "CUSTOM") parts.push(`${fmt(c.rowCount ?? 0)} baris`);
  if ((c.eventIds?.length ?? 0) > 1) parts.push(`${c.eventIds!.length} acara · ${c.onePerCompetition ? "1 sijil / peserta × pertandingan" : "1 sijil / acara"}`);
  if (c.eventNameOverride) parts.push(`Nama acara: "${c.eventNameOverride}"`);
  return parts.filter(Boolean);
}

// ── New generator form ───────────────────────────────────────────────────────
function NewGenerator({ templates, events, onCreated, onCancel, initial, editing }: {
  templates: Template[]; events: EventOpt[]; onCreated: () => void; onCancel: () => void;
  /** Duplicate: start from an existing generator's settings (saved as a new generator). */
  initial?: Job | null;
  /** Edit: change this generator's own settings. */
  editing?: Job | null;
}) {
  const base = editing ?? initial;
  // Once certificates exist, the template and recipient source stay as they are.
  const locked = !!editing && editing.created + editing.skipped > 0;
  const c = base?.config;
  const [templateId, setTemplateId] = useState(base && (editing || templates.some(t => t.id === base.templateId)) ? base.templateId : "");
  const [source, setSource] = useState<Source | "">(base?.source ?? "");
  const [eventIds, setEventIds] = useState<string[]>(c?.eventIds?.length ? c.eventIds : c?.eventId ? [c.eventId] : []);
  const [competitions, setCompetitions] = useState<Comp[]>([]);
  const [codes, setCodes] = useState<string[]>(c?.competitionCodes ?? []);
  const [onePerCompetition, setOnePerCompetition] = useState(c?.onePerCompetition ?? false);
  const [label, setLabel] = useState(editing ? c?.label ?? "" : "");
  const [cardColor, setCardColor] = useState(c?.cardColor ?? "default");
  const [eventRules, setEventRules] = useState<Record<string, EventRule>>(c?.eventRules ?? {});
  // The old single switch: the default for events without a rule of their own.
  const attendedOnly = c?.attendedOnly ?? false;
  const [rankFrom, setRankFrom] = useState(c?.rankFrom ?? 1);
  const [rankTo, setRankTo] = useState(c?.rankTo ?? 3);
  const [verifiedOnly, setVerifiedOnly] = useState(c?.verifiedOnly ?? true);
  const [resultsBy, setResultsBy] = useState<ResultsBy>(c?.resultsBy ?? "CONFIG");
  const [rankByGrade, setRankByGrade] = useState(c?.rankByGrade ?? false);
  // Competitions ranked by grade; null = not picked yet (all in scope).
  const [gradeCodesPick, setGradeCodesPick] = useState<string[] | null>(c?.rankByGradeCodes?.length ? c.rankByGradeCodes : null);
  const [contingentType, setContingentType] = useState(c?.contingentType ?? "");
  const [customText, setCustomText] = useState("");
  const [eventNameOverride, setOverride] = useState(c?.eventNameOverride ?? "");
  const [distributionLevel, setDistributionLevel] = useState<DistLevel>(c?.distributionLevel ?? "NONE");

  // Duplicating / editing a generator with events: load their competitions for the filter
  useEffect(() => {
    const ids = base?.config.eventIds?.length ? base.config.eventIds : base?.config.eventId ? [base.config.eventId] : [];
    if (!ids.length) return;
    let alive = true;
    call<{ competitions: Comp[] }>(`${API}?eventId=${ids.join(",")}`)
      .then(j => { if (alive) setCompetitions(j.competitions); }).catch(() => {});
    return () => { alive = false; };
  }, [base]);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState("");

  const winnersLike = RESULT_WINNERS.includes(source as Source) || source === "EVENT_WINNERS_PREGEN";
  const participation = PARTICIPATION.includes(source as Source);
  const needsEvent = participation || winnersLike;
  // Participants and winners may come from several events; pre-event blanks from one.
  const multiEvent = participation || RESULT_WINNERS.includes(source as Source);
  const chosenEvents = multiEvent ? eventIds : eventIds.slice(0, 1);
  // Each event's team rule; events without one start from the old single
  // "hadir sahaja" switch and their scope's default.
  const ruleOf = (id: string): Required<EventRule> => ({
    acceptance: eventRules[id]?.acceptance ?? defaultAcceptance(events.find(e => e.id === id)?.scope ?? ""),
    attendedOnly: eventRules[id]?.attendedOnly ?? attendedOnly,
    walkIn: eventRules[id]?.walkIn ?? "NONE",
    eventName: eventRules[id]?.eventName ?? "",
  });
  const setRule = (id: string, patch: EventRule) => setEventRules(r => ({ ...r, [id]: { ...ruleOf(id), ...patch } }));
  // Trainers / Contingent Manager Portal users: no event, no portal distribution
  // …and Penyertaan Kontinjen (every contingent with a registered team)
  const personSource = source === "TRAINERS" || source === "MANAGERS" || source === "CONTINGENT_PARTICIPATION";
  const customRows = source === "CUSTOM" ? parseCustom(customText) : [];
  const chosen = templates.find(t => t.id === templateId);

  /** Replace the event at index i (i = length adds one; "" removes it). */
  async function pickEvent(i: number, id: string) {
    const next = [...chosenEvents];
    if (id) next[i] = id; else next.splice(i, 1);
    const ids = [...new Set(next.filter(Boolean))];
    setEventIds(ids); setCompetitions([]);
    // Each competition as its Konfigurasi keputusan says (Kebangsaan / Negeri)
    if (i === 0 && id) setResultsBy("CONFIG");
    if (ids.length) call<{ competitions: Comp[] }>(`${API}?eventId=${ids.join(",")}`)
      .then(j => { setCompetitions(j.competitions); setCodes(cs => cs.filter(x => j.competitions.some(c => c.code === x))); }).catch(() => {});
    else setCodes([]);
  }

  async function save() {
    setSaving(true); setErr("");
    try {
      await call(editing ? `${API}/${editing.id}` : API, { method: editing ? "PUT" : "POST", body: JSON.stringify({
        templateId, source,
        config: { label, cardColor, eventId: chosenEvents[0], eventIds: chosenEvents, onePerCompetition, competitionCodes: codes,
                  attendedOnly: chosenEvents[0] ? ruleOf(chosenEvents[0]).attendedOnly : attendedOnly,
                  eventRules: participation || winnersLike ? Object.fromEntries(chosenEvents.map(id => [id, ruleOf(id)])) : undefined,
                  rankFrom, rankTo, verifiedOnly, resultsBy,
                  rankByGrade: gradeEnabled,
                  rankByGradeCodes: gradeEnabled ? gradeCodes : undefined,
                  contingentType, eventNameOverride, distributionLevel,
                  rows: source === "CUSTOM" ? customRows : undefined },
      }) });
      onCreated();
    } catch (e) { setErr(e instanceof Error ? e.message : "Gagal"); }
    finally { setSaving(false); }
  }

  const sel = "h-9 rounded-md border bg-white px-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-sky-200";
  // Pre-event blanks can be printed per grade too (pregenSlots).
  const gradeSource = winnersLike && resultsBy !== "INTERNATIONAL";
  const gradeEnabled = gradeSource && rankByGrade;
  const gradeInScope = codes.length ? codes : competitions.map(c => c.code);
  const gradeCodes = (gradeCodesPick ?? gradeInScope).filter(x => gradeInScope.includes(x));
  const ready = (!gradeEnabled || gradeCodes.length > 0) && templateId && source && (!needsEvent || chosenEvents.length > 0) && (source !== "CUSTOM" || customRows.length > 0 || (!!editing && editing.source === "CUSTOM")) && (!winnersLike || rankTo >= rankFrom) && !(source === "EVENT_WINNERS_PREGEN" && resultsBy === "INTERNATIONAL");

  return (
    <div className={cn("rounded-xl border bg-white p-5 shadow-sm", base && "border-sky-300 ring-2 ring-sky-100")}>
      {editing && (
        <p className="mb-3 flex items-center gap-1.5 text-xs text-sky-800">
          <Pencil className="h-3.5 w-3.5" /> Mengedit penjana &ldquo;{editing.templateName}&rdquo; ({SOURCE_LABEL[editing.source]}).
          {locked
            ? " Sijil telah dijana — templat dan data penerima tidak boleh ditukar. Edaran terus dikemas kini; tetapan lain (cth. nama acara) hanya mengubah sijil sedia ada apabila anda klik Jana semula dan tandakan “Kemas kini sijil sedia ada”."
            : " Perubahan terpakai pada Jana seterusnya."}
        </p>
      )}
      {!editing && initial && (
        <p className="mb-3 flex items-center gap-1.5 text-xs text-sky-800">
          <Copy className="h-3.5 w-3.5" /> Salinan tetapan daripada penjana &ldquo;{initial.templateName}&rdquo; ({SOURCE_LABEL[initial.source]}).
          Ubah suai, kemudian simpan sebagai penjana baharu.
          {initial.source === "CUSTOM" && " Senarai Custom perlu ditampal semula."}
        </p>
      )}
      <div className="mb-3 space-y-1">
        <p className="text-xs font-medium text-zinc-500">Label <span className="font-normal text-zinc-400">(pilihan — dipaparkan pada kad penjana)</span></p>
        <input value={label} onChange={e => setLabel(e.target.value)} maxLength={120}
          placeholder="cth. ASC — Pemenang ikut darjah (Kebangsaan)"
          className="h-9 w-full max-w-xl rounded-md border bg-white px-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-sky-200" />
      </div>
      <div className="mb-3 space-y-1">
        <p className="text-xs font-medium text-zinc-500">Warna kad</p>
        <div className="flex flex-wrap items-center gap-1.5">
          {CARD_PRESETS.map(p => (
            <button key={p.key} type="button" onClick={() => setCardColor(p.key)} title={p.label}
              className={cn("flex items-center gap-1.5 rounded-md border px-2 py-1 text-xs transition-shadow",
                cardColor === p.key ? "ring-2 ring-offset-1" : "hover:shadow-sm")}
              style={{ backgroundColor: p.bg, borderColor: p.border, color: p.accent, ...(cardColor === p.key ? { ["--tw-ring-color" as string]: p.accent } : {}) }}>
              <span className="h-3 w-3 rounded-full border" style={{ backgroundColor: p.border, borderColor: p.accent }} />
              {p.label}
            </button>
          ))}
          <label title="Warna sendiri"
            className={cn("flex cursor-pointer items-center gap-1.5 rounded-md border px-2 py-1 text-xs",
              isHexColor(cardColor) ? "ring-2 ring-offset-1" : "hover:shadow-sm")}
            style={isHexColor(cardColor) ? { ...cardStyle(cardColor), color: cardColors(cardColor).accent, ["--tw-ring-color" as string]: cardColors(cardColor).accent } : undefined}>
            <input type="color" value={isHexColor(cardColor) ? cardColor : "#085782"} onChange={e => setCardColor(e.target.value)}
              className="h-4 w-5 cursor-pointer border-0 bg-transparent p-0" />
            {isHexColor(cardColor) ? cardColor.toUpperCase() : "Warna sendiri…"}
          </label>
        </div>
      </div>
      <div className="flex flex-wrap items-start gap-3">
        <div className="space-y-1">
          <p className="text-xs font-medium text-zinc-500">Template</p>
          <select value={templateId} onChange={e => setTemplateId(e.target.value)} disabled={locked} className={cn(sel, "w-72 disabled:bg-zinc-100")}>
            {editing && !templates.some(t => t.id === editing.templateId) && <option value={editing.templateId}>{editing.templateName}</option>}
            <option value="">Pilih templat…</option>
            {templates.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
          {chosen && <p className="text-[11px] text-zinc-400">{chosen.season.name} · {chosen.targetType}</p>}
        </div>
        <ArrowRight className="mt-8 h-4 w-4 text-zinc-300" />
        <div className="min-w-0 flex-1 space-y-1">
          <p className="text-xs font-medium text-zinc-500">Data Penerima</p>
          <select value={source} onChange={e => setSource(e.target.value as Source)} disabled={locked} className={cn(sel, "w-56 disabled:bg-zinc-100")}>
            <option value="">Pilih…</option>
            {/* Penyertaan Umum has its own section (GeneralParticipationSection) */}
            {(Object.keys(SOURCE_LABEL) as Source[]).filter(s => s !== "GENERAL" || editing?.source === "GENERAL").map(s => <option key={s} value={s}>{SOURCE_LABEL[s]}</option>)}
          </select>

          {source && (
            <div className="mt-2 space-y-3 rounded-lg border bg-zinc-50/60 p-3 text-sm">
              {needsEvent && (
                <div className="flex flex-wrap items-start gap-2">
                  <span className="w-28 pt-2 text-xs text-zinc-500">Acara</span>
                  <div className="space-y-1.5">
                    {[...chosenEvents, ...(chosenEvents.length === 0 || multiEvent ? [""] : [])].map((id, i) => (
                      <div key={`${i}:${id}`} className="flex items-center gap-1.5">
                        <select value={id} onChange={e => pickEvent(i, e.target.value)} className={cn(sel, "w-80", !id && i > 0 && "border-dashed text-zinc-400")}>
                          <option value="">{i === 0 ? "Pilih acara…" : "+ Tambah acara lain…"}</option>
                          {events.filter(e => e.id === id || !chosenEvents.includes(e.id)).map(e => <option key={e.id} value={e.id}>{e.name} ({e.scope})</option>)}
                        </select>
                        {id && chosenEvents.length > 1 && (
                          <button type="button" onClick={() => pickEvent(i, "")} title="Buang acara ini"
                            className="rounded p-1 text-zinc-400 hover:bg-zinc-100 hover:text-red-600"><X className="h-3.5 w-3.5" /></button>
                        )}
                      </div>
                    ))}
                    {multiEvent && chosenEvents.length > 1 && (
                      <div className="max-w-xl space-y-1.5 pt-1">
                        <div className="flex flex-wrap gap-1.5 text-xs">
                          {([[false, "Satu sijil setiap acara"], [true, "Satu sijil setiap peserta × pertandingan"]] as const).map(([v, l]) => (
                            <button key={String(v)} type="button" onClick={() => setOnePerCompetition(v)}
                              className={cn("rounded-md border px-2.5 py-1 font-medium transition-colors",
                                onePerCompetition === v ? "border-[#085782] bg-[#085782] text-white" : "bg-white text-zinc-600 hover:bg-zinc-50")}>
                              {l}
                            </button>
                          ))}
                        </div>
                        <p className="text-[11px] text-zinc-400">
                          {onePerCompetition
                            ? "Peserta yang sama dalam pertandingan yang sama di beberapa acara menerima satu sijil sahaja — daripada acara pertama (mengikut susunan di atas) yang dia sertai."
                            : "Peserta yang sama dalam dua acara menerima sijil bagi setiap acara."}
                          {" "}Penerima dijana mengikut susunan acara di atas, dengan nama acara masing-masing (kecuali nama acara ditetapkan).
                        </p>
                      </div>
                    )}
                  </div>
                </div>
              )}
              {personSource && (
                <p className="text-[11px] text-zinc-400">
                  {source === "TRAINERS"
                    ? "Semua jurulatih berdaftar — satu sijil setiap jurulatih, dengan kontinjen masing-masing."
                    : source === "CONTINGENT_PARTICIPATION"
                    ? "Semua kontinjen yang berdaftar dalam sekurang-kurangnya satu pertandingan — satu sijil setiap kontinjen; nama penerima ialah nama sekolah / institusi (atau nama kontinjen). Dipaparkan di bawah sijil sekolah di Portal Pengurus."
                    : "Semua pengguna Portal Pengurus Kontinjen — satu sijil setiap pengurus, dengan kontinjen pertama yang diurus."}
                  {" "}Tidak terikat kepada acara{source === "CONTINGENT_PARTICIPATION" ? "." : " dan tidak diedarkan ke portal."}
                </p>
              )}
              {needsEvent && competitions.length > 0 && (
                <div className="flex flex-wrap items-start gap-2">
                  <span className="w-28 pt-1 text-xs text-zinc-500">Pertandingan</span>
                  <div className="flex max-w-xl flex-1 flex-wrap gap-1">
                    <button type="button" onClick={() => setCodes([])}
                      className={cn("rounded-full border px-2 py-0.5 text-[11px]", codes.length === 0 ? "border-[#085782] bg-[#085782] text-white" : "bg-white text-zinc-600")}>Semua</button>
                    {competitions.filter(c => !c.walkIn || participation || winnersLike).map(c => {
                      const on = codes.includes(c.code);
                      return (
                        <button key={c.code} type="button" title={c.name}
                          onClick={() => setCodes(on ? codes.filter(x => x !== c.code) : [...codes, c.code])}
                          className={cn("rounded-full border px-2 py-0.5 font-mono text-[11px]", on ? "border-[#085782] bg-sky-50 text-[#085782]" : c.walkIn ? "border-amber-200 bg-amber-50 text-amber-800" : "bg-white text-zinc-600")}>
                          {c.code}{c.walkIn && <span className="ml-1 font-sans text-[9px] font-semibold uppercase">walk-in</span>}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
              {winnersLike && chosenEvents.length > 0 && (
                <div className="flex flex-wrap items-start gap-2 text-xs">
                  <span className="w-28 pt-2 text-zinc-500">Pertandingan</span>
                  <div className="flex-1 space-y-2">
                    {chosenEvents.map(id => {
                      const r = ruleOf(id);
                      const name = events.find(e => e.id === id)?.name ?? id;
                      return (
                        <div key={id} className={cn("flex flex-wrap items-center gap-2", chosenEvents.length > 1 && "rounded-md border bg-white px-2.5 py-2")}>
                          {chosenEvents.length > 1 && <span className="w-44 truncate font-medium text-zinc-700" title={name}>{name}</span>}
                          <span className="text-zinc-500">Berdaftar</span>
                          <select value={r.acceptance === "NONE" ? "NONE" : "ACCEPTED"} onChange={e => setRule(id, { acceptance: e.target.value as Acceptance })} className={cn(sel, "h-8 w-32 text-xs")}>
                            <option value="ACCEPTED">Termasuk</option>
                            <option value="NONE">Tiada</option>
                          </select>
                          <span className="ml-2 text-zinc-500">Walk-in</span>
                          <select value={r.walkIn === "NONE" ? "NONE" : "CONFIRMED"} onChange={e => setRule(id, { walkIn: e.target.value as WalkInRule })} className={cn(sel, "h-8 w-32 text-xs")}>
                            <option value="NONE">Tiada</option>
                            <option value="CONFIRMED">Termasuk</option>
                          </select>
                        </div>
                      );
                    })}
                    <p className="text-[11px] text-zinc-400">
                      Pemenang pertandingan walk-in mengikut keputusan penghakiman walk-in (pasukan: setiap ahli).
                      {source === "EVENT_WINNERS_PREGEN" && " Sijil kosong walk-in dijana berasingan dan hanya dipadankan dengan pemenang walk-in."}
                    </p>
                  </div>
                </div>
              )}
              {participation && chosenEvents.length > 0 && (
                <div className="flex flex-wrap items-start gap-2 text-xs">
                  <span className="w-28 pt-2 text-zinc-500">Penerima dikira</span>
                  <div className="flex-1 space-y-2">
                    {chosenEvents.map(id => {
                      const r = ruleOf(id);
                      const name = events.find(e => e.id === id)?.name ?? id;
                      return (
                        <div key={id} className={cn("space-y-1.5", chosenEvents.length > 1 && "rounded-md border bg-white px-2.5 py-2")}>
                          {chosenEvents.length > 1 && <p className="truncate font-medium text-zinc-700" title={name}>{name}</p>}
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="w-36 text-zinc-500">Pertandingan berdaftar</span>
                            <select value={r.acceptance} onChange={e => setRule(id, { acceptance: e.target.value as Acceptance })} className={cn(sel, "h-8 w-52 text-xs")}>
                              <option value="ACCEPTED">Pasukan diterima sahaja</option>
                              <option value="NOT_REJECTED">Semua kecuali ditolak</option>
                              <option value="NONE">Tiada</option>
                            </select>
                            <label className={cn("flex items-center gap-1.5 text-zinc-600", r.acceptance === "NONE" && "opacity-40")}>
                              <input type="checkbox" checked={r.attendedOnly} disabled={r.acceptance === "NONE"}
                                onChange={e => setRule(id, { attendedOnly: e.target.checked })} /> Hadir sahaja
                            </label>
                          </div>
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="w-36 text-zinc-500">Pertandingan walk-in</span>
                            <select value={r.walkIn} onChange={e => setRule(id, { walkIn: e.target.value as WalkInRule })} className={cn(sel, "h-8 w-52 text-xs")}>
                              <option value="NONE">Tiada</option>
                              <option value="CONFIRMED">Disahkan sahaja</option>
                              <option value="NOT_REJECTED">Semua kecuali ditolak / dibatalkan</option>
                            </select>
                          </div>
                        </div>
                      );
                    })}
                    <p className="text-[11px] text-zinc-400">
                      &ldquo;Semua kecuali ditolak&rdquo; untuk acara yang pasukannya tidak pernah diterima (cth. saringan / dalam talian).
                      &ldquo;Hadir sahaja&rdquo; = pasukan yang mendaftar masuk di kaunter. Walk-in berpasukan: setiap ahli pasukan menerima sijil.
                    </p>
                  </div>
                </div>
              )}
              {(source === "EVENT_WINNERS_TRAINERS" || source === "EVENT_WINNERS_SCHOOLS") && (
                <p className="rounded-md border border-violet-200 bg-violet-50 px-2.5 py-2 text-[11px] leading-relaxed text-violet-900">
                  {source === "EVENT_WINNERS_TRAINERS"
                    ? <>Satu sijil bagi <b>setiap jurulatih pasukan yang menang</b> (pasukan × jurulatih), dengan pertandingan dan anugerah pasukan. Dipaparkan di bawah jurulatih di Portal Pengurus.</>
                    : <>Satu sijil bagi <b>setiap sekolah / kontinjen pasukan yang menang</b> (pasukan × kontinjen — pasukan gabungan negeri memberi satu sijil kepada setiap kontinjen ahlinya). Nama penerima ialah nama sekolah / institusi.</>}
                </p>
              )}
              {source === "EVENT_WINNERS_PREGEN" && (
                <p className="rounded-md border border-sky-200 bg-sky-50 px-2.5 py-2 text-[11px] leading-relaxed text-sky-900">
                  Sijil <b>kosong</b> dijana sebelum acara untuk setiap pertandingan × kedudukan × ahli pasukan (saiz pasukan maksimum)
                  {" "}— dan × negeri bagi pertandingan yang disusun ikut negeri — dengan nombor siri sebenar, sedia untuk dicetak.
                  Sijil kosong tidak dipaparkan di portal. Selepas keputusan, klik <b>Padankan pemenang</b> untuk mengikat setiap sijil kepada pemenang.
                </p>
              )}
              {winnersLike && (
                <>
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="w-28 text-zinc-500">Results by</span>
                    {(Object.entries(RESULTS_BY_LABEL) as [ResultsBy, string][]).filter(([v]) => source !== "EVENT_WINNERS_PREGEN" || v !== "INTERNATIONAL").map(([v, l]) => (
                      <button key={v} type="button" onClick={() => setResultsBy(v)}
                        className={cn("rounded-md border px-2.5 py-1 font-medium transition-colors",
                          resultsBy === v ? "border-[#085782] bg-[#085782] text-white" : "bg-white text-zinc-600 hover:bg-zinc-50")}>
                        {l}
                      </button>
                    ))}
                    <span className="text-zinc-400">
                      {resultsBy === "CONFIG" ? "Setiap pertandingan mengikut Penghakiman → Konfigurasi keputusan (Kebangsaan / Negeri), sama seperti halaman Keputusan."
                        : resultsBy === "STATE" ? "Kedudukan dikira semula dalam setiap negeri."
                        : resultsBy === "INTERNATIONAL" ? "2 teratas setiap negara (termasuk Malaysia), disusun bersama."
                        : "Kedudukan merentas semua negeri."}
                    </span>
                  </div>
                  {gradeSource && (
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="w-28 text-zinc-500">Rank by class grade?</span>
                      {([[false, "No"], [true, "Yes"]] as const).map(([v, l]) => (
                        <button key={l} type="button" onClick={() => setRankByGrade(v)}
                          className={cn("rounded-md border px-2.5 py-1 font-medium transition-colors",
                            rankByGrade === v ? "border-[#085782] bg-[#085782] text-white" : "bg-white text-zinc-600 hover:bg-zinc-50")}>
                          {l}
                        </button>
                      ))}
                      <span className="text-zinc-400">
                        {rankByGrade ? `Kedudukan dikira semula dalam setiap darjah / tingkatan (cth. Asia Spark Quizzly). Pasukan: darjah tertinggi ahlinya. Medan {{class_grade}} mencetak darjah.${source === "EVENT_WINNERS_PREGEN" ? " Sijil kosong dijana bagi setiap darjah pasukan berdaftar (walk-in tidak)." : ""}`
                          : resultsBy === "CONFIG" ? "Ikut konfigurasi pertandingan (Pertandingan → Kedudukan ikut darjah)."
                          : "Kedudukan tidak diasingkan mengikut darjah / tingkatan."}
                      </span>
                    </div>
                  )}
                  {gradeEnabled && (
                    <div className="flex flex-wrap items-start gap-2 text-xs">
                      <span className="w-28 pt-1 text-zinc-500">Pertandingan ikut darjah</span>
                      <div className="flex max-w-xl flex-1 flex-col gap-1">
                        <div className="flex flex-wrap gap-1">
                          {gradeInScope.map(code => {
                            const on = gradeCodes.includes(code);
                            const comp = competitions.find(c => c.code === code);
                            return (
                              <button key={code} type="button" title={comp?.name}
                                onClick={() => setGradeCodesPick(prev => {
                                  const cur = (prev ?? gradeInScope).filter(x => gradeInScope.includes(x));
                                  return cur.includes(code) ? cur.filter(x => x !== code) : [...cur, code];
                                })}
                                className={cn("rounded-full border px-2 py-0.5 font-mono text-[11px]",
                                  on ? "border-indigo-600 bg-indigo-600 text-white" : "bg-white text-zinc-500 hover:bg-zinc-50")}>
                                {code}
                              </button>
                            );
                          })}
                          <button type="button" onClick={() => setGradeCodesPick(gradeInScope)} className="ml-1 text-[11px] text-sky-700 hover:underline">Semua</button>
                          <button type="button" onClick={() => setGradeCodesPick([])} className="text-[11px] text-zinc-400 hover:underline">Kosongkan</button>
                        </div>
                        <span className={gradeCodes.length ? "text-zinc-400" : "text-red-600"}>
                          {gradeCodes.length
                            ? `${gradeCodes.length} daripada ${gradeInScope.length} pertandingan dikira ikut darjah; yang lain ikut "Results by" di atas.`
                            : "Pilih sekurang-kurangnya satu pertandingan."}
                        </span>
                      </div>
                    </div>
                  )}
                  <div className="flex items-center gap-2 text-xs">
                    <span className="w-28 text-zinc-500">Kedudukan</span>
                    <input type="number" min={1} value={rankFrom} onChange={e => setRankFrom(Number(e.target.value) || 1)} className={cn(sel, "h-8 w-16")} />
                    <span>–</span>
                    <input type="number" min={1} value={rankTo} onChange={e => setRankTo(Number(e.target.value) || 1)} className={cn(sel, "h-8 w-16")} />
                    <span className="text-zinc-400">Anugerah: 1 Tempat Pertama · 2+ Tempat Ke-n</span>
                  </div>
                  <label className="flex items-center gap-2 text-xs text-zinc-600">
                    <span className="w-28 text-zinc-500">Keputusan</span>
                    <input type="checkbox" checked={verifiedOnly} onChange={e => setVerifiedOnly(e.target.checked)} /> Pertandingan yang telah disahkan (VERIFIED) sahaja
                    {source === "EVENT_WINNERS_PREGEN" && <span className="text-zinc-400">(semasa memadankan pemenang)</span>}
                  </label>
                </>
              )}
              {source === "ALL_REGISTERED" && (
                <div className="flex items-center gap-2">
                  <span className="w-28 text-xs text-zinc-500">Kontinjen</span>
                  <select value={contingentType} onChange={e => setContingentType(e.target.value)} className={cn(sel, "w-56")}>
                    {CONTINGENT_TYPES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                  </select>
                </div>
              )}
              {source === "CUSTOM" && (
                <div className="space-y-1">
                  <p className="text-xs text-zinc-500">
                    Tampal dari Excel / CSV. Baris pertama boleh menjadi tajuk: <span className="font-mono text-[11px]">{CUSTOM_COLUMNS.join(", ")}</span>.
                    Tanpa tajuk, lajur dibaca dalam susunan itu.
                  </p>
                  <textarea value={customText} onChange={e => setCustomText(e.target.value)} rows={5}
                    placeholder={"nama,ic,kontingen,pertandingan,anugerah\nAli bin Abu,080101-01-0101,SMK Bukit Jalil,Cabaran EZBOT,Tempat Pertama"}
                    className="w-full rounded-md border bg-white p-2 font-mono text-xs focus:outline-none focus:ring-2 focus:ring-sky-200" />
                  <p className="text-[11px] text-zinc-400">
                    {fmt(customRows.length)} baris dikesan.
                    {editing?.source === "CUSTOM" && !customRows.length && ` Biarkan kosong untuk mengekalkan ${fmt(editing.config.rowCount ?? 0)} baris sedia ada.`}
                  </p>
                </div>
              )}
              {!personSource && (
              <div className="flex flex-wrap items-center gap-2">
                <span className="w-28 text-xs text-zinc-500">Edaran</span>
                <select value={distributionLevel} onChange={e => setDistributionLevel(e.target.value as DistLevel)} className={cn(sel, "w-56")}>
                  {(Object.keys(DIST_LABEL) as DistLevel[]).map(l => <option key={l} value={l}>{DIST_LABEL[l]}</option>)}
                </select>
                <span className="text-[11px] text-zinc-400">Lajur sijil di portal pengurus / peserta (Certificates → Distribution). “Tiada” = tidak diedarkan.</span>
              </div>
              )}
              <div className="flex flex-wrap items-center gap-2">
                <span className="w-28 text-xs text-zinc-500">Nama acara</span>
                <input value={eventNameOverride} onChange={e => setOverride(e.target.value)} maxLength={120}
                  placeholder={needsEvent ? "Kosongkan untuk guna nama acara asal" : "Pilihan — dicetak pada sijil"}
                  className={cn(sel, "w-80")} />
                {multiEvent && chosenEvents.length > 1 && <span className="text-[11px] text-zinc-400">untuk semua acara di bawah yang tidak ditetapkan sendiri</span>}
              </div>
              {multiEvent && chosenEvents.length > 1 && (participation || winnersLike) && (
                <div className="flex flex-wrap items-start gap-2">
                  <span className="w-28 pt-2 text-xs text-zinc-500">Nama setiap acara</span>
                  <div className="space-y-1.5">
                    {chosenEvents.map(id => {
                      const name = events.find(e => e.id === id)?.name ?? id;
                      return (
                        <div key={id} className="flex flex-wrap items-center gap-2 text-xs">
                          <span className="w-44 truncate text-zinc-600" title={name}>{name}</span>
                          <input value={ruleOf(id).eventName} onChange={e => setRule(id, { eventName: e.target.value })} maxLength={120}
                            placeholder={eventNameOverride.trim() || name} className={cn(sel, "h-8 w-72 text-xs")} />
                        </div>
                      );
                    })}
                    <p className="text-[11px] text-zinc-400">Dicetak pada sijil penerima acara tersebut. Kosongkan untuk guna nama acara di atas (atau nama acara asal).</p>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
      {err && <p className="mt-3 text-xs text-red-600">{err}</p>}
      <div className="mt-4 flex justify-end gap-2">
        <Button variant="outline" size="sm" onClick={onCancel}>Batal</Button>
        <Button size="sm" onClick={save} disabled={!ready || saving}>
          {saving && <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />} {editing ? "Simpan perubahan" : "Simpan penjana"}
        </Button>
      </div>
    </div>
  );
}

/** Remember the grouping for a year; "none" clears it. */
function saveGroupCookie(g: GroupBy) {
  document.cookie = g === "none"
    ? `${GENERATOR_GROUP_COOKIE}=; path=/organizer/certificates/generator; max-age=0; samesite=lax`
    : `${GENERATOR_GROUP_COOKIE}=${g}; path=/organizer/certificates/generator; max-age=${60 * 60 * 24 * 365}; samesite=lax`;
}

// ── Page ─────────────────────────────────────────────────────────────────────
export function CertificateGeneratorClient({ initialGroupBy = "none" }: { initialGroupBy?: GroupBy }) {
  const [jobs, setJobs] = useState<Job[]>([]);
  const [templates, setTemplates] = useState<Template[]>([]);
  const [events, setEvents] = useState<EventOpt[]>([]);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [duplicateFrom, setDuplicateFrom] = useState<Job | null>(null);
  const [editingJob, setEditingJob] = useState<Job | null>(null);
  const [linking, setLinking] = useState<Job | null>(null);
  const [sampling, setSampling] = useState<Job | null>(null);
  const [running, setRunning] = useState<{ id: string; processed: number; total: number; created: number; skipped: number; updated: number } | null>(null);
  const [refresh, setRefresh] = useState(false);
  const [regenOpen, setRegenOpen] = useState(false);
  const [err, setErr] = useState("");
  const [notice, setNotice] = useState("");
  const [groupBy, setGroupByState] = useState<GroupBy>(initialGroupBy);
  const setGroupBy = (g: GroupBy) => { setGroupByState(g); saveGroupCookie(g); };

  const load = useCallback(async () => {
    try {
      const j = await call<{ jobs: Job[]; templates: Template[]; events: EventOpt[] }>(API);
      setJobs(j.jobs); setTemplates(j.templates); setEvents(j.events);
    } catch (e) { setErr(e instanceof Error ? e.message : "Gagal"); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial load
    load();
  }, [load]);

  // Penyertaan Umum is set up in its own section; the newest GENERAL generator is the active one.
  const generalJob = jobs.find(j => j.source === "GENERAL") ?? null;
  const listJobs = jobs.filter(j => j.source !== "GENERAL");

  const [confirmRun, setConfirmRun] = useState<Job | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<Job | null>(null);

  async function run(job: Job) {
    setConfirmRun(null);
    setErr("");
    let offset: number | null = 0, created = 0, skipped = 0, updated = 0;
    setRunning({ id: job.id, processed: 0, total: job.total, created: 0, skipped: 0, updated: 0 });
    try {
      while (offset !== null) {
        const r: { created: number; skipped: number; updated: number; processed: number; total: number; nextOffset: number | null } =
          await call(`${API}/${job.id}`, { method: "POST", body: JSON.stringify({ offset, refresh }) });
        created += r.created; skipped += r.skipped; updated += r.updated ?? 0;
        setRunning({ id: job.id, processed: r.processed, total: r.total, created, skipped, updated });
        offset = r.nextOffset;
      }
      if (updated) setErr("");
      setNotice(updated ? `${fmt(updated)} sijil sedia ada dikemas kini · ${fmt(created)} baharu`
        : skipped ? `${fmt(created)} sijil baharu · ${fmt(skipped)} sijil sedia ada tidak diubah (anugerah/kedudukan lama kekal). Untuk mengemas kininya, klik Jana semula dan tandakan "Kemas kini sijil sedia ada".`
        : "");
    } catch (e) { setErr(e instanceof Error ? e.message : "Gagal menjana"); }
    finally { setRunning(null); setRefresh(false); load(); }
  }

  async function setResultsBy(job: Job, resultsBy: ResultsBy) {
    setErr(""); setNotice("");
    try {
      await call(`${API}/${job.id}`, { method: "PATCH", body: JSON.stringify({ resultsBy }) });
      setNotice(`Kedudukan ditukar ke "${RESULTS_BY_LABEL[resultsBy]}" · klik Jana semula dan tandakan "Kemas kini sijil sedia ada" untuk mengemas kini sijil yang telah dijana`);
      load();
    } catch (e) { setErr(e instanceof Error ? e.message : "Gagal"); }
  }

  async function setDistribution(job: Job, level: DistLevel) {
    setErr(""); setNotice("");
    try {
      const r = await call<{ applied: number }>(`${API}/${job.id}`, { method: "PATCH", body: JSON.stringify({ distributionLevel: level }) });
      setNotice(`Edaran ditukar ke "${DIST_LABEL[level]}" · ${fmt(r.applied)} sijil sedia ada dikemas kini`);
      load();
    } catch (e) { setErr(e instanceof Error ? e.message : "Gagal"); }
  }

  async function remove(job: Job) {
    setConfirmDelete(null);
    await call(`${API}/${job.id}`, { method: "DELETE" }).catch(() => {});
    load();
  }

  return (
    <div className="mx-auto max-w-6xl space-y-6 p-6">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-zinc-900">Certificate Generator</h1>
          <p className="mt-0.5 text-sm text-zinc-500">
            Jana rekod sijil daripada templat untuk peserta acara, pemenang acara, semua peserta berdaftar atau senarai sendiri.
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <Button variant="outline" onClick={() => setRegenOpen(true)} disabled={!jobs.length || !!running}>
            <RotateCcw className="mr-1.5 h-4 w-4" /> Regenerate by request
          </Button>
          {!creating && (
            <Button onClick={() => { setDuplicateFrom(null); setEditingJob(null); setCreating(true); }} disabled={!templates.length}>
              <Plus className="mr-1.5 h-4 w-4" /> Create New Generator
            </Button>
          )}
        </div>
      </div>

      {!loading && !templates.length && (
        <p className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs text-amber-800">
          Tiada templat yang telah diterbitkan. Terbitkan templat di <Link href="/organizer/certificates" className="underline">Templates</Link> dahulu.
        </p>
      )}

      {creating && (
        <NewGenerator key={editingJob ? `edit-${editingJob.id}` : duplicateFrom?.id ?? "new"} templates={templates} events={events}
          initial={duplicateFrom} editing={editingJob}
          onCreated={() => { setCreating(false); setDuplicateFrom(null); setEditingJob(null); load(); }}
          onCancel={() => { setCreating(false); setDuplicateFrom(null); setEditingJob(null); }} />
      )}

      {err && <p className="flex items-center gap-1.5 text-xs text-red-600"><AlertTriangle className="h-3.5 w-3.5" /> {err}</p>}
      {notice && <p className="flex items-center gap-1.5 text-xs text-emerald-700"><CheckCircle2 className="h-3.5 w-3.5" /> {notice}</p>}

      {!loading && (
        <GeneralParticipationSection key={generalJob?.id ?? "none"} templates={templates} job={generalJob} onSaved={load} />
      )}

      {loading ? (
        <div className="flex h-40 items-center justify-center"><Loader2 className="h-5 w-5 animate-spin text-zinc-400" /></div>
      ) : listJobs.length === 0 ? (
        <p className="rounded-xl border border-dashed bg-white py-12 text-center text-sm text-zinc-400">Belum ada penjana. Klik “Create New Generator”.</p>
      ) : (
        <div className="space-y-5">
          <div className="flex items-center gap-1.5 text-xs">
            <span className="text-zinc-500">Kumpulkan ikut</span>
            {GROUP_BY.map(g => (
              <button key={g.key} onClick={() => setGroupBy(g.key)}
                className={cn("rounded-md border px-2.5 py-1 font-medium transition-colors",
                  groupBy === g.key ? "border-[#085782] bg-[#085782] text-white" : "bg-white text-zinc-600 hover:bg-zinc-50")}>
                {g.label}
              </button>
            ))}
          </div>
          {groupJobs(listJobs, groupBy).map(group => (
          <div key={group.key} className="space-y-3">
            {group.label && (
              <h2 className="flex items-baseline gap-2 border-b pb-1 text-sm font-semibold text-zinc-800">
                {group.label}
                <span className="text-[11px] font-normal text-zinc-400">
                  {group.jobs.length} penjana · {fmt(group.jobs.reduce((s, j) => s + j.created + j.skipped, 0))} sijil
                </span>
              </h2>
            )}
          {group.jobs.map(j => {
            const isRunning = running?.id === j.id;
            const pct = isRunning && running.total ? Math.round((running.processed / running.total) * 100) : j.status === "DONE" ? 100 : 0;
            return (
              <div key={j.id} className="rounded-xl border bg-white p-4 shadow-sm" style={cardStyle(j.config.cardColor)}>
                {j.config.label && (
                  <h3 className="mb-2.5 border-b pb-2 text-sm font-semibold"
                    style={{ color: cardColors(j.config.cardColor).accent, borderColor: cardColors(j.config.cardColor).border }}>
                    {j.config.label}
                  </h3>
                )}
                <div className="flex flex-wrap items-start gap-3">
                  <div className="w-64 min-w-0">
                    <p className="text-[11px] font-medium text-zinc-400">Template</p>
                    <p className="truncate rounded-md border bg-zinc-50 px-2.5 py-1.5 text-sm" title={j.templateName}>{j.templateName}</p>
                  </div>
                  <ArrowRight className="mt-6 h-4 w-4 shrink-0 text-zinc-300" />
                  <div className="min-w-0 flex-1">
                    <p className="text-[11px] font-medium text-zinc-400">Data Penerima</p>
                    <p className="rounded-md border bg-zinc-50 px-2.5 py-1.5 text-sm font-medium">{SOURCE_LABEL[j.source]}</p>
                    <div className="mt-1 flex flex-wrap items-center gap-1">
                      {RESULT_WINNERS.includes(j.source) && (
                        <select value={j.config.resultsBy ?? "NATIONAL"} disabled={!!running} title="Kedudukan dikira"
                          onChange={e => setResultsBy(j, e.target.value as ResultsBy)}
                          className="h-6 rounded border bg-white px-1 text-[11px] text-zinc-600">
                          {(Object.keys(RESULTS_BY_SHORT) as ResultsBy[]).map(v => <option key={v} value={v}>{RESULTS_BY_SHORT[v]}</option>)}
                        </select>
                      )}
                      {describe(j, !RESULT_WINNERS.includes(j.source)).map(d => <span key={d} className="rounded border bg-white px-1.5 py-0.5 text-[11px] text-zinc-600">{d}</span>)}
                      {j.source !== "TRAINERS" && j.source !== "MANAGERS" && j.source !== "CONTINGENT_PARTICIPATION" && (
                      <label className="ml-1 inline-flex items-center gap-1 text-[11px] text-zinc-500">
                        Edaran
                        <select value={j.config.distributionLevel ?? "NONE"} disabled={!!running}
                          onChange={e => setDistribution(j, e.target.value as DistLevel)}
                          className={cn("h-6 rounded border bg-white px-1 text-[11px]",
                            (j.config.distributionLevel ?? "NONE") === "NONE" ? "text-zinc-500" : "border-emerald-300 text-emerald-700")}>
                          {(Object.keys(DIST_LABEL) as DistLevel[]).map(l => <option key={l} value={l}>{DIST_LABEL[l]}</option>)}
                        </select>
                      </label>
                      )}
                    </div>
                  </div>
                  <ArrowRight className="mt-6 h-4 w-4 shrink-0 text-zinc-300" />
                  <div className="w-64">
                    <p className="text-[11px] font-medium text-zinc-400">Tindakan</p>
                    <div className="flex items-center gap-1.5">
                      <Button size="sm" className="h-8 flex-1" onClick={() => setConfirmRun(j)} disabled={!!running}>
                        {isRunning ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                          : j.status === "DONE" ? <RotateCcw className="mr-1.5 h-3.5 w-3.5" /> : <Play className="mr-1.5 h-3.5 w-3.5" />}
                        {isRunning ? "Menjana…" : j.status === "DONE" ? "Jana semula" : "Jana"}
                      </Button>
                      <button onClick={() => { setDuplicateFrom(null); setEditingJob(j); setCreating(true); window.scrollTo({ top: 0, behavior: "smooth" }); }}
                        disabled={!!running} title="Edit tetapan penjana ini"
                        className="rounded p-1.5 text-zinc-400 hover:bg-amber-50 hover:text-amber-700 disabled:opacity-40">
                        <Pencil className="h-4 w-4" />
                      </button>
                      <button onClick={() => { setEditingJob(null); setDuplicateFrom(j); setCreating(true); window.scrollTo({ top: 0, behavior: "smooth" }); }}
                        disabled={!!running} title="Duplikasi tetapan ke penjana baharu"
                        className="rounded p-1.5 text-zinc-400 hover:bg-sky-50 hover:text-sky-700 disabled:opacity-40">
                        <Copy className="h-4 w-4" />
                      </button>
                      <button onClick={() => setConfirmDelete(j)} disabled={!!running} title="Padam penjana"
                        className="rounded p-1.5 text-zinc-300 hover:bg-red-50 hover:text-red-600 disabled:opacity-40">
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                    <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-zinc-100">
                      <div className={cn("h-full rounded-full transition-all duration-300", j.status === "FAILED" && !isRunning ? "bg-red-500" : "bg-[#085782]")}
                        style={{ width: `${pct}%` }} />
                    </div>
                    <p className="mt-1 text-[11px] text-zinc-500">
                      {isRunning
                        ? `${fmt(running.processed)} / ${fmt(running.total)} · ${fmt(running.created)} baharu${running.updated ? ` · ${fmt(running.updated)} dikemas kini` : ""} · ${fmt(running.skipped)} dilangkau`
                        : j.status === "DONE"
                          ? <span className="inline-flex items-center gap-1 text-emerald-700"><CheckCircle2 className="h-3 w-3" /> {fmt(j.created)} dijana · {fmt(j.skipped)} sedia ada · {fmt(j.total)} penerima</span>
                          : j.status === "FAILED"
                            ? <span className="inline-flex items-center gap-1 text-red-600"><X className="h-3 w-3" /> {j.error}</span>
                            : `${fmt(j.total)} penerima · belum dijana`}
                    </p>
                  </div>
                </div>
                <div className="mt-2 flex items-center justify-between gap-3">
                  <p className="text-[11px] text-zinc-400">
                    Dicipta {new Date(j.createdAt).toLocaleString("ms-MY", { dateStyle: "medium", timeStyle: "short" })}{j.createdBy && ` oleh ${j.createdBy}`}
                  </p>
                  {/* This generator's issued certificates: review + download */}
                  <span className="flex shrink-0 items-center gap-2">
                  <button type="button" onClick={() => setSampling(j)} disabled={!!running}
                    title="Lihat contoh sijil sebelum Jana — tiada sijil dikeluarkan"
                    className="inline-flex items-center gap-1.5 rounded-md border bg-white px-2.5 py-1 text-xs font-medium text-zinc-700 hover:bg-zinc-50 disabled:opacity-50">
                    <FileSearch className="h-3.5 w-3.5" /> Pratonton
                  </button>
                  {j.source === "EVENT_WINNERS_PREGEN" && j.created + j.skipped > 0 && (
                    <button type="button" onClick={() => setLinking(j)} disabled={!!running}
                      className="inline-flex items-center gap-1.5 rounded-md border border-emerald-300 bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-800 hover:bg-emerald-100 disabled:opacity-50">
                      <Link2 className="h-3.5 w-3.5" /> Padankan pemenang
                    </button>
                  )}
                  <Link href={`/organizer/certificates/generator/${j.id}`}
                    className="inline-flex shrink-0 items-center gap-1.5 rounded-md border bg-white px-2.5 py-1 text-xs font-medium text-[#085782] hover:bg-sky-50">
                    <Eye className="h-3.5 w-3.5" /> Lihat sijil{j.created + j.skipped > 0 ? ` (${fmt(j.created + j.skipped)})` : ""}
                  </Link>
                  </span>
                </div>
              </div>
            );
          })}
          </div>
          ))}
        </div>
      )}

      {regenOpen && (
        <RegenerateByRequestDialog
          jobs={[...listJobs, ...(generalJob ? [generalJob] : [])]
            .filter(j => j.source !== "EVENT_WINNERS_PREGEN")
            .map(j => ({ id: j.id, templateName: j.templateName, source: j.source, sourceLabel: SOURCE_LABEL[j.source], eventName: j.eventName, label: j.config.label }))}
          onClose={changed => { setRegenOpen(false); if (changed) load(); }} />
      )}
      {linking && <PregenLinkDialog job={linking} onClose={() => { setLinking(null); load(); }} />}
      {sampling && <GeneratorSampleDialog job={sampling} onClose={() => setSampling(null)} />}

      {/* Confirm: generate */}
      <Dialog open={!!confirmRun} onOpenChange={o => { if (!o) setConfirmRun(null); }}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{confirmRun?.total ? "Jana sijil?" : "Tiada penerima"}</DialogTitle>
            <DialogDescription>
              {confirmRun?.total
                ? confirmRun.source === "EVENT_WINNERS_PREGEN"
                  ? <><b>{fmt(confirmRun.total)}</b> sijil kosong <b>{confirmRun.templateName}</b> akan dijana (pra-acara). Slot yang sudah mempunyai sijil akan dilangkau; sijil yang telah dipadankan kepada pemenang tidak diubah.</>
                  : <>Sijil <b>{confirmRun.templateName}</b> akan dijana untuk <b>{fmt(confirmRun.total)}</b> penerima. Penerima yang sudah mempunyai sijil templat ini akan dilangkau.</>
                : <>Tiada penerima yang sepadan dengan tetapan penjana ini{confirmRun && RESULT_WINNERS.includes(confirmRun.source) && confirmRun.config.verifiedOnly !== false
                    ? " — keputusan pertandingan acara ini mungkin belum disahkan (VERIFIED). Sahkan keputusan dahulu, atau cipta penjana baharu tanpa pilihan “disahkan sahaja”."
                    : "."} Jumlah penerima dikira semula setiap kali dijana.</>}
            </DialogDescription>
          </DialogHeader>
          {confirmRun && (
            <div className="space-y-1 rounded-lg border bg-zinc-50 px-3 py-2 text-xs text-zinc-600">
              <p><span className="text-zinc-400">Data Penerima:</span> {SOURCE_LABEL[confirmRun.source]}</p>
              {describe(confirmRun).map(d => <p key={d}>{d}</p>)}
            </div>
          )}
          {confirmRun && confirmRun.created + confirmRun.skipped > 0 && (
            <label className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
              <input type="checkbox" className="mt-0.5" checked={refresh} onChange={e => setRefresh(e.target.checked)} />
              <span>
                <b>Kemas kini sijil sedia ada</b> — {confirmRun.source === "EVENT_WINNERS_PREGEN"
                  ? <>sijil kosong yang telah dijana diperbaharui mengikut tetapan semasa (cth. nama acara, pertandingan). Sijil yang
                    telah dipadankan kepada pemenang mengekalkan pemenangnya — hanya nama acara dan pertandingan dikemas kini.</>
                  : <>sijil yang telah dijana untuk penerima ini diperbaharui mengikut data dan istilah semasa (cth. anugerah, nama,
                    kontinjen, nama acara).</>}{" "}
                Nombor siri, kod pengesahan dan tarikh kekal. Sijil yang dibatalkan tidak diubah.
              </span>
            </label>
          )}
          <DialogFooter>
            {confirmRun && (
              <Button variant="ghost" className="mr-auto" onClick={() => { setSampling(confirmRun); setConfirmRun(null); setRefresh(false); }}>
                <FileSearch className="mr-1.5 h-3.5 w-3.5" /> Pratonton dahulu
              </Button>
            )}
            <Button variant="outline" onClick={() => { setConfirmRun(null); setRefresh(false); }}>Batal</Button>
            <Button onClick={() => confirmRun && run(confirmRun)}>
              <Play className="mr-1.5 h-3.5 w-3.5" /> {confirmRun?.total ? "Jana" : "Cuba jana juga"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Confirm: delete */}
      <Dialog open={!!confirmDelete} onOpenChange={o => { if (!o) setConfirmDelete(null); }}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Padam penjana?</DialogTitle>
            <DialogDescription>
              Penjana <b>{confirmDelete?.templateName}</b> ({confirmDelete && SOURCE_LABEL[confirmDelete.source]}) akan dipadam.
              Sijil yang telah dijana <b>tidak</b> dipadam — urus di halaman Issued.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirmDelete(null)}>Batal</Button>
            <Button variant="destructive" onClick={() => confirmDelete && remove(confirmDelete)}>
              <Trash2 className="mr-1.5 h-3.5 w-3.5" /> Padam
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
