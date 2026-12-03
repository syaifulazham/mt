"use client";

import { isRanked } from "@/lib/sharedRank";
import { Fragment, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft, Trophy, Plus, Trash2, Loader2, Copy, Check,
  Eye, EyeOff, ExternalLink, Globe, Lock, Medal, FileDown, Download, ShieldCheck, ArrowUp,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { JudgingBadge, JudgingStatusStrip, judgingTheme, type ResultsJudging } from "@/components/organizer/judging/JudgingBadge";
import { ResultsVerification } from "@/components/organizer/judging/JudgingVerifyActions";
import { STATUS_CHIP } from "@/components/organizer/judging/JudgingStatusPanel";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { formatDuration } from "@/lib/judgingTime";

// ── Types ──────────────────────────────────────────────────────────────────────

type RankEntry = {
  rank: number; teamId: string; teamName: string;
  contingentName: string; contingentLogo: string | null;
  totalScore: number; bestTime: number | null;
  selected: boolean;
};

type StateGroup = {
  stateId: string; stateName: string; bestScore: number;
  teams: RankEntry[];
};

type CompetitionRanking = {
  id: string; name: string; code: string;
  targetGroup: { id: string; code: string; name: string } | null;
  /** Judging lifecycle of the competition (OPEN | COMPLETED | VERIFIED). */
  judging?: ResultsJudging;
  rankings: RankEntry[];
  stateGroups: StateGroup[];
  /** Penghakiman → Konfigurasi keputusan: the view each competition opens in. */
  resultScope: "NATIONAL" | "STATE";
  /** "DUEL": the rankings are the duel's Kedudukan Akhir; totals are duel points. */
  judgingMethod?: string;
  /** Pertandingan → Kedudukan ikut darjah: opens on the Darjah view. */
  rankByGrade?: boolean;
  gradeGroups?: { key: string; label: string; teams: RankEntry[] }[];
};

type ResultsView = "NATIONAL" | "STATE" | "GRADE";

type Endpoint = {
  id: string; routeSlug: string; passcode: string | null;
  label: string | null; status: string; competitionIds: string[];
  createdAt: string;
};

type EventInfo = { id: string; name: string; slug: string; scope: string };

// ── Helpers ────────────────────────────────────────────────────────────────────

const fmtTime = (s: number) => formatDuration(s);

const MEDAL: Record<number, { icon: string; cls: string }> = {
  1: { icon: "🥇", cls: "text-amber-500" },
  2: { icon: "🥈", cls: "text-slate-400" },
  3: { icon: "🥉", cls: "text-orange-400" },
};


// ── Switch toggle ──────────────────────────────────────────────────────────────

function Switch({ checked, onChange, disabled }: { checked: boolean; onChange: () => void; disabled?: boolean }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={onChange}
      className={cn(
        "relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 focus:outline-none disabled:cursor-not-allowed disabled:opacity-50",
        checked ? "bg-emerald-500" : "bg-zinc-300",
      )}
    >
      <span className={cn(
        "pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow ring-0 transition-transform duration-200",
        checked ? "translate-x-4" : "translate-x-0",
      )} />
    </button>
  );
}

// ── EndpointRow ────────────────────────────────────────────────────────────────

function EndpointRow({ ep, eventId, onDelete, onStatusChange }: {
  ep: Endpoint; eventId: string;
  onDelete: (id: string) => void;
  onStatusChange: (id: string, status: string) => void;
}) {
  const [showPass, setShowPass] = useState(false);
  const [copied, setCopied] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [toggling, setToggling] = useState(false);

  const url = `${typeof window !== "undefined" ? window.location.origin : ""}/results/${ep.routeSlug}`;

  async function handleCopy() {
    await navigator.clipboard.writeText(url);
    setCopied(true); setTimeout(() => setCopied(false), 2000);
  }

  async function handleDelete() {
    setDeleting(true);
    try {
      await fetch(`/api/v2/organizer/events/${eventId}/results-endpoints/${ep.id}`, { method: "DELETE" });
      onDelete(ep.id);
    } finally { setDeleting(false); }
  }

  async function toggleStatus() {
    setToggling(true);
    const next = ep.status === "ACTIVE" ? "CLOSED" : "ACTIVE";
    try {
      const res = await fetch(`/api/v2/organizer/events/${eventId}/results-endpoints/${ep.id}`, {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: next }),
      });
      if (res.ok) onStatusChange(ep.id, next);
    } finally { setToggling(false); }
  }

  return (
    <tr className={cn("border-b last:border-0 hover:bg-zinc-50/60 transition-colors", ep.status === "CLOSED" && "opacity-50")}>
      <td className="px-4 py-3 text-sm">
        {ep.label
          ? <span className="font-medium text-zinc-800">{ep.label}</span>
          : <span className="text-zinc-300 italic text-xs">—</span>
        }
      </td>
      <td className="px-4 py-3">
        <div className="flex items-center gap-1.5">
          <span className="text-xs font-mono text-zinc-500 truncate max-w-[160px]">/results/{ep.routeSlug}</span>
          <button onClick={handleCopy} className="p-0.5 rounded hover:bg-zinc-200 shrink-0">
            {copied ? <Check className="h-3.5 w-3.5 text-green-500" /> : <Copy className="h-3.5 w-3.5 text-zinc-400" />}
          </button>
          <Link href={`/results/${ep.routeSlug}`} target="_blank" className="p-0.5 rounded hover:bg-zinc-200 shrink-0">
            <ExternalLink className="h-3.5 w-3.5 text-zinc-400" />
          </Link>
        </div>
      </td>
      <td className="px-4 py-3">
        {ep.passcode ? (
          <div className="flex items-center gap-1.5">
            <Lock className="h-3 w-3 text-zinc-400" />
            <span className={cn("font-mono font-bold tracking-widest text-sm", ep.status === "ACTIVE" ? "text-rose-700" : "text-zinc-400")}>
              {showPass ? ep.passcode : "••••••"}
            </span>
            <button onClick={() => setShowPass(v => !v)} className="p-0.5 rounded hover:bg-zinc-100">
              {showPass ? <EyeOff className="h-3.5 w-3.5 text-zinc-400" /> : <Eye className="h-3.5 w-3.5 text-zinc-400" />}
            </button>
          </div>
        ) : (
          <span className="flex items-center gap-1 text-xs text-green-600"><Globe className="h-3 w-3" /> Awam</span>
        )}
      </td>
      <td className="px-4 py-3">
        <span className={cn("text-[10px] font-bold px-2 py-0.5 rounded-full",
          ep.status === "ACTIVE" ? "bg-green-100 text-green-700" : "bg-zinc-100 text-zinc-400"
        )}>
          {ep.status}
        </span>
      </td>
      <td className="px-4 py-3">
        <div className="flex items-center gap-2 justify-end">
          <button onClick={toggleStatus} disabled={toggling}
            className="text-[11px] text-zinc-400 hover:text-zinc-700 font-medium flex items-center gap-1">
            {toggling && <Loader2 className="h-3 w-3 animate-spin" />}
            {ep.status === "ACTIVE" ? "Tutup" : "Buka"}
          </button>
          <button onClick={handleDelete} disabled={deleting} className="p-1 rounded hover:bg-red-50">
            {deleting ? <Loader2 className="h-3.5 w-3.5 animate-spin text-red-400" /> : <Trash2 className="h-3.5 w-3.5 text-red-400" />}
          </button>
        </div>
      </td>
    </tr>
  );
}

// ── CompetitionTabs — grouped by target group, sorted by code ──────────────────

function CompetitionTabs({ competitions, activeId, onSelect }: {
  competitions: CompetitionRanking[];
  activeId: string;
  onSelect: (id: string) => void;
}) {
  type Group = { id: string | null; code: string | null; name: string | null; items: CompetitionRanking[] };
  const groupMap = new Map<string | null, Group>();

  const sorted = [...competitions].sort((a, b) => a.code.localeCompare(b.code));
  for (const c of sorted) {
    const key = c.targetGroup?.id ?? null;
    if (!groupMap.has(key)) {
      groupMap.set(key, { id: key, code: c.targetGroup?.code ?? null, name: c.targetGroup?.name ?? null, items: [] });
    }
    groupMap.get(key)!.items.push(c);
  }

  const groups = [...groupMap.values()].sort((a, b) => {
    if (a.code === null) return 1;
    if (b.code === null) return -1;
    return a.code.localeCompare(b.code);
  });

  if (groups.length === 1 && groups[0].id === null) {
    return (
      <div className="flex gap-1 flex-wrap">
        {groups[0].items.map((c) => (
          <CompetitionTab key={c.id} c={c} active={activeId === c.id} onSelect={onSelect} />
        ))}
      </div>
    );
  }

  // A table: the target group in the first column, then up to TAB_COLUMNS codes
  // per row, continuing on the next row under the same group. One grid for every
  // group, so the columns line up down the whole list. Each label spans its
  // group's rows; the next label is pinned to column 1, which starts a new row.
  return (
    <div className="w-full overflow-x-auto">
      <div className="grid gap-x-1.5 gap-y-0.5 items-start"
        style={{ gridTemplateColumns: `auto repeat(${TAB_COLUMNS}, minmax(3.75rem, max-content))` }}>
        {groups.map((g) => {
          const rows = Math.max(1, Math.ceil(g.items.length / TAB_COLUMNS));
          return (
            <Fragment key={g.id ?? "__none"}>
              <span className="text-[10px] font-semibold text-zinc-400 uppercase tracking-wide whitespace-nowrap leading-6 pr-2"
                style={{ gridColumnStart: 1, gridRowEnd: `span ${rows}` }}>
                {g.code ?? "Lain-lain"}
              </span>
              {g.items.map((c) => (
                <CompetitionTab key={c.id} c={c} active={activeId === c.id} onSelect={onSelect} fill />
              ))}
            </Fragment>
          );
        })}
      </div>
    </div>
  );
}

/** Competition codes per row in the table layout. */
const TAB_COLUMNS = 10;

// ── Competition tab ────────────────────────────────────────────────────────────
// Code button with a judging marker: a shield inside once VERIFIED, and an
// arrow beneath pointing at it while something awaits a Super Admin's
// verification — the whole competition ("Semua") or any state announced
// SELESAI. Every tab reserves the marker row so they stay aligned.

function CompetitionTab({ c, active, onSelect, fill = false }: {
  c: CompetitionRanking; active: boolean; onSelect: (id: string) => void;
  /** Stretch to the table cell so every button in a column is the same width. */
  fill?: boolean;
}) {
  const status = c.judging?.status;
  const rows = c.judging?.rows ?? [];
  // Rows announced SELESAI and not yet verified ("Semua" and/or states)
  const waiting = rows.length > 0
    ? rows.filter(r => r.judgingStatus === "COMPLETED")
    : status === "COMPLETED" ? [{ stateId: null, stateName: "Semua" }] : [];
  const waitingLabel = waiting.map(r => r.stateId === null ? "Semua" : r.stateName).join(", ");
  // Green once VERIFIED, orange while anything awaits verification, grey otherwise.
  // The selected tab is the solid shade of its colour, ringed so it stands out.
  const tone = status === "VERIFIED" ? "verified" : waiting.length > 0 ? "waiting" : "open";
  const toneClass = {
    // Unselected tabs carry a thin outline so they still show on the card's own
    // green (verified) or amber (waiting) header.
    verified: active ? "bg-emerald-600 text-white ring-2 ring-emerald-300 ring-offset-1" : "bg-emerald-50 text-emerald-800 ring-1 ring-inset ring-emerald-300 hover:bg-emerald-100",
    waiting:  active ? "bg-orange-500 text-white ring-2 ring-orange-300 ring-offset-1"   : "bg-orange-50 text-orange-800 ring-1 ring-inset ring-orange-300 hover:bg-orange-100",
    open:     active ? "bg-rose-600 text-white ring-2 ring-rose-300 ring-offset-1"       : "bg-white text-zinc-500 ring-1 ring-inset ring-zinc-200 hover:bg-zinc-100",
  }[tone];
  return (
    <div className="flex flex-col items-center gap-0.5">
      <button onClick={() => onSelect(c.id)}
        title={`${c.code} – ${c.name}${status === "VERIFIED" ? " · VERIFIED" : ""}${waiting.length ? ` · menunggu pengesahan: ${waitingLabel}` : ""}`}
        className={cn("text-xs px-3 py-1 rounded-full font-medium transition-colors inline-flex items-center justify-center gap-1 whitespace-nowrap",
          fill && "w-full", toneClass)}>
        {c.code}
        {status === "VERIFIED" && <ShieldCheck className="h-3 w-3" />}
      </button>
      <span className="h-3.5 flex items-center" aria-hidden={waiting.length === 0}>
        {waiting.length > 0 && (
          <ArrowUp className="h-3.5 w-3.5 text-orange-500 animate-bounce" strokeWidth={3}
            aria-label={`Menunggu pengesahan: ${waitingLabel}`} />
        )}
      </span>
    </div>
  );
}

// ── Contingent cell ────────────────────────────────────────────────────────────

function ContingentCell({ name, logo }: { name: string; logo: string | null }) {
  return (
    <div className="flex items-center gap-2">
      {logo
        // eslint-disable-next-line @next/next/no-img-element
        ? <img src={logo} alt="" className="w-6 h-6 rounded-full object-cover border shrink-0"
            onError={e => { (e.target as HTMLImageElement).style.display = "none"; }} />
        : <div className="w-6 h-6 rounded-full bg-zinc-200 flex items-center justify-center text-[9px] font-bold text-zinc-500 shrink-0">
            {name.slice(0, 2).toUpperCase()}
          </div>
      }
      <span className="text-sm text-zinc-600">{name}</span>
    </div>
  );
}

// ── Main component ─────────────────────────────────────────────────────────────

export function EventResultsClient({
  event, competitionRankings: rankingsProp, endpoints: initialEndpoints, canWrite, isSuperAdmin = false,
}: {
  event: EventInfo;
  competitionRankings: CompetitionRanking[];
  endpoints: Endpoint[];
  canWrite: boolean;
  isSuperAdmin?: boolean;
}) {
  // Verify / reopen from this page updates the competition's judging in place.
  const [judgingOverride, setJudgingOverride] = useState<Record<string, ResultsJudging>>({});
  const competitionRankings = rankingsProp.map(c => judgingOverride[c.id] ? { ...c, judging: judgingOverride[c.id] } : c);

  const [endpoints, setEndpoints] = useState(initialEndpoints);
  const [activeComp, setActiveComp] = useState(competitionRankings[0]?.id ?? "");
  const [creating, setCreating] = useState(false);
  const [showCreate, setShowCreate] = useState(false);
  const [createLabel, setCreateLabel] = useState("");
  const [requirePasscode, setRequirePasscode] = useState(false);
  const [createErr, setCreateErr] = useState("");

  // Download modal state
  const [showDownload, setShowDownload] = useState(false);
  const [dlCompScope, setDlCompScope] = useState<"all" | "select">("all");
  const [dlSelectedComps, setDlSelectedComps] = useState<Set<string>>(new Set());
  const [dlRankedBy, setDlRankedBy] = useState<"config" | "national" | "state" | "grade">("config");
  // Kebangsaan / Negeri picked on this page; otherwise the competition's own setting.
  const [viewOverride, setViewOverride] = useState<Record<string, ResultsView>>({});
  const [downloading, setDownloading] = useState(false);

  // Selected state map — synced with preregistration page's TeamEvent.selected
  const [selectedMap, setSelectedMap] = useState<Map<string, boolean>>(() => {
    const m = new Map<string, boolean>();
    for (const comp of competitionRankings) {
      for (const r of comp.rankings) m.set(r.teamId, r.selected);
      for (const g of comp.stateGroups) for (const r of g.teams) m.set(r.teamId, r.selected);
      for (const g of comp.gradeGroups ?? []) for (const r of g.teams) m.set(r.teamId, r.selected);
    }
    return m;
  });
  const [togglingIds, setTogglingIds] = useState<Set<string>>(new Set());


  async function toggleSelected(teamId: string) {
    const current = selectedMap.get(teamId) ?? false;
    const next = !current;
    setSelectedMap((prev) => new Map(prev).set(teamId, next));
    setTogglingIds((prev) => new Set(prev).add(teamId));
    try {
      const res = await fetch(`/api/v2/organizer/events/${event.id}/preregistration/teams`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ teamId, selected: next }),
      });
      if (!res.ok) throw new Error();
    } catch {
      setSelectedMap((prev) => new Map(prev).set(teamId, current));
    } finally {
      setTogglingIds((prev) => { const s = new Set(prev); s.delete(teamId); return s; });
    }
  }

  async function handleCreate() {
    setCreating(true); setCreateErr("");
    try {
      const res = await fetch(`/api/v2/organizer/events/${event.id}/results-endpoints`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ label: createLabel || undefined, requirePasscode }),
      });
      const j = await res.json();
      if (!res.ok) throw new Error(j.error ?? "Gagal");
      setEndpoints(prev => [j.data, ...prev]);
      setShowCreate(false); setCreateLabel(""); setRequirePasscode(false);
    } catch (e) {
      setCreateErr(e instanceof Error ? e.message : "Gagal");
    } finally { setCreating(false); }
  }

  async function handleDownload() {
    setDownloading(true);
    try {
      const toExport = dlCompScope === "all"
        ? competitionRankings
        : competitionRankings.filter(c => dlSelectedComps.has(c.id));
      if (toExport.length === 0) return;
      const { exportResultsExcel } = await import("@/lib/export/eventResultsExport");
      await exportResultsExcel({ eventName: event.name, competitions: toExport, rankedBy: dlRankedBy });
      setShowDownload(false);
    } finally { setDownloading(false); }
  }

  const activeRanking = competitionRankings.find(c => c.id === activeComp);
  const theme = judgingTheme(activeRanking?.judging?.status);
  const defaultView: ResultsView = activeRanking?.rankByGrade ? "GRADE" : activeRanking?.resultScope ?? "NATIONAL";
  const activeView: ResultsView = activeRanking ? (viewOverride[activeRanking.id] ?? defaultView) : "NATIONAL";
  const useGradeGroups = activeView === "GRADE" && (activeRanking?.gradeGroups?.length ?? 0) > 0;
  const useStateGroups = activeView === "STATE" && (activeRanking?.stateGroups.length ?? 0) > 0;
  const hasData = useStateGroups
    ? (activeRanking?.stateGroups.length ?? 0) > 0
    : (activeRanking?.rankings.length ?? 0) > 0;
  const viewOptions = ([["NATIONAL", "Kebangsaan"], ["STATE", "Negeri"], ["GRADE", "Darjah / Tingkatan"]] as const)
    .filter(([v]) => v === "NATIONAL" || (v === "STATE" ? (activeRanking?.stateGroups.length ?? 0) > 0 : (activeRanking?.gradeGroups?.length ?? 0) > 0));

  const isDuel = activeRanking?.judgingMethod === "DUEL";
  // Shared table headers
  const thead = (
    <tr className="border-b bg-zinc-50/40 text-xs font-semibold text-zinc-500 uppercase tracking-wide">
      <th className="px-4 py-2.5 text-center w-12">#</th>
      <th className="px-4 py-2.5">Pasukan</th>
      <th className="px-4 py-2.5">Kontinjen</th>
      <th className="px-4 py-2.5 text-center w-24">{isDuel ? "Mata" : "Markah"}</th>
      <th className="px-4 py-2.5 text-center w-20">Masa</th>
      <th className="px-4 py-2.5 text-center w-16">Pilih</th>
    </tr>
  );

  function renderTeamRow(r: RankEntry) {
    const isSelected = selectedMap.get(r.teamId) ?? false;
    const isToggling = togglingIds.has(r.teamId);
    return (
      <tr key={r.teamId} className={cn("border-b last:border-0 hover:bg-zinc-50/40",
        r.rank <= 3 && "bg-amber-50/30")}>
        <td className="px-4 py-3 text-center">
          {MEDAL[r.rank]
            ? <span className="text-lg">{MEDAL[r.rank].icon}</span>
            : <span className="text-xs font-bold text-zinc-400">{isRanked(r.rank) ? r.rank : "—"}</span>
          }
        </td>
        <td className="px-4 py-3 font-medium text-zinc-800">{r.teamName}</td>
        <td className="px-4 py-3">
          <ContingentCell name={r.contingentName} logo={r.contingentLogo} />
        </td>
        <td className="px-4 py-3 text-center font-bold text-rose-700">{isDuel ? r.totalScore : r.totalScore.toFixed(1)}</td>
        <td className="px-4 py-3 text-center text-xs font-mono text-sky-600">
          {r.bestTime != null ? fmtTime(r.bestTime) : "—"}
        </td>
        <td className="px-4 py-3 text-center">
          {isToggling
            ? <Loader2 className="h-4 w-4 animate-spin text-zinc-400 mx-auto" />
            : <Switch checked={isSelected} onChange={() => toggleSelected(r.teamId)} disabled={!canWrite} />
          }
        </td>
      </tr>
    );
  }

  return (
    <div className="p-6 max-w-5xl mx-auto space-y-6">
      {/* Header */}
      <div className="flex items-center gap-3">
        <Link href={`/organizer/events/${event.slug}/manage`}
          className="flex items-center gap-1.5 text-xs text-zinc-400 hover:text-zinc-700 transition-colors shrink-0">
          <ArrowLeft className="h-3.5 w-3.5" /> Kembali
        </Link>
        <div>
          <div className="flex items-center gap-2">
            <Trophy className="h-5 w-5 text-rose-500" />
            <h1 className="text-xl font-bold text-zinc-900">Keputusan</h1>
          </div>
          <p className="text-sm text-zinc-400 mt-0.5">{event.name}</p>
        </div>
      </div>

      {/* Live rankings — header turns green once the competition's judging is VERIFIED */}
      <div className={cn("rounded-xl border bg-white shadow-sm overflow-hidden transition-colors", theme.card)}>
        <div className={cn("px-5 py-3 border-b flex items-center justify-between gap-3 flex-wrap transition-colors", theme.header)}>
          <h2 className={cn("text-sm font-semibold flex items-center gap-2 shrink-0", theme.title)}>
            <Medal className={cn("h-4 w-4 text-rose-400", theme.icon)} />
            {activeRanking
              ? <span className="flex items-center gap-2">
                  <span>Keputusan <span className={cn("font-mono text-rose-600", theme.code)}>{activeRanking.code}</span> {activeRanking.name}</span>
                  <JudgingBadge judging={activeRanking.judging} />
                </span>
              : "Kedudukan Semasa"
            }
          </h2>
          <div className="flex items-center gap-2 flex-wrap min-w-0 w-full">
            <CompetitionTabs competitions={competitionRankings} activeId={activeComp} onSelect={setActiveComp} />
            <Button size="sm" variant="outline"
              className="h-7 text-xs gap-1 border-rose-200 text-rose-700 hover:bg-rose-50 shrink-0"
              onClick={() => {
                setDlCompScope("all");
                setDlSelectedComps(new Set());
                setShowDownload(true);
              }}>
              <FileDown className="h-3 w-3" /> Muat Turun
            </Button>
          </div>
        </div>
        <JudgingStatusStrip judging={activeRanking?.judging} />
        {activeRanking && viewOptions.length > 1 && (
          <div className="px-5 py-2 border-b flex items-center gap-2 flex-wrap text-xs">
            <span className="text-zinc-500">Paparan</span>
            <div className="inline-flex rounded-lg border bg-white p-0.5">
              {viewOptions.map(([v, label]) => (
                <button key={v} type="button"
                  onClick={() => setViewOverride(p => ({ ...p, [activeRanking.id]: v }))}
                  className={cn("rounded-md px-3 py-1 font-medium transition-colors",
                    activeView === v ? "bg-zinc-800 text-white" : "text-zinc-500 hover:bg-zinc-100")}>
                  {label}
                </button>
              ))}
            </div>
            <span className="text-zinc-400">
              {activeView === defaultView
                ? (activeRanking.rankByGrade
                    ? `Kedudukan ikut darjah (Pertandingan)${activeRanking.resultScope === "STATE" ? " · dalam setiap negeri" : ""}`
                    : "Ikut Konfigurasi keputusan (Penghakiman)")
                : activeRanking.rankByGrade
                  ? "Konfigurasi: kedudukan ikut darjah"
                  : `Konfigurasi keputusan: ${activeRanking.resultScope === "STATE" ? "Negeri" : "Kebangsaan"}`}
            </span>
          </div>
        )}
        {/* Per-state verification (Semua + states) */}
        {activeRanking?.judging && (
          <ResultsVerification
            code={activeRanking.code}
            name={activeRanking.name}
            judging={activeRanking.judging}
            unit="pasukan"
            isSuperAdmin={isSuperAdmin}
            onChanged={j => setJudgingOverride(p => ({ ...p, [activeRanking.id]: j }))}
          />
        )}

        {!activeRanking || !hasData ? (
          <div className="py-12 text-center text-sm text-zinc-400">
            {isDuel ? "Belum ada pusingan duel yang disahkan untuk pertandingan ini." : "Tiada markah direkodkan lagi untuk pertandingan ini."}
          </div>
        ) : useGradeGroups ? (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>{thead}</thead>
              <tbody>
                {activeRanking.gradeGroups!.map((group) => (
                  <Fragment key={group.key}>
                    <tr className="bg-indigo-50 border-b border-indigo-100">
                      <td colSpan={6} className="px-4 py-1.5">
                        <span className="text-[11px] font-bold text-indigo-700 uppercase tracking-wide">{group.label}</span>
                        <span className="ml-2 text-[10px] text-indigo-400">{group.teams.length} pasukan</span>
                      </td>
                    </tr>
                    {group.teams.map(renderTeamRow)}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>
        ) : useStateGroups ? (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>{thead}</thead>
              <tbody>
                {activeRanking.stateGroups.map((group) => (
                  <Fragment key={group.stateId}>
                    <tr className="bg-zinc-100 border-b border-zinc-200">
                      <td colSpan={6} className="px-4 py-1.5">
                        <span className="text-[11px] font-bold text-zinc-600 uppercase tracking-wide">
                          {group.stateName}
                        </span>
                        {(() => {
                          // This state's own judging status (from the verification table)
                          const st = activeRanking.judging?.rows?.find(r => r.stateId === group.stateId)?.judgingStatus;
                          if (!st || st === "OPEN") return null;
                          const chip = STATUS_CHIP[st];
                          return <span className={cn("ml-2 text-[9px] font-bold px-1.5 py-px rounded-full border", chip.cls)}>{chip.label}</span>;
                        })()}
                      </td>
                    </tr>
                    {group.teams.map(renderTeamRow)}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>{thead}</thead>
              <tbody>{activeRanking.rankings.map(renderTeamRow)}</tbody>
            </table>
          </div>
        )}
      </div>

      {/* Public endpoints */}
      <div className="rounded-xl border bg-white shadow-sm overflow-hidden">
        <div className="px-5 py-3 border-b bg-zinc-50 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-zinc-700 flex items-center gap-2">
            <Globe className="h-4 w-4 text-zinc-400" /> Paparan Awam
          </h2>
          {canWrite && (
            <Button size="sm" variant="outline"
              className="h-7 text-xs gap-1 border-rose-200 text-rose-700 hover:bg-rose-50"
              onClick={() => { setShowCreate(true); setCreateLabel(""); setRequirePasscode(false); setCreateErr(""); }}>
              <Plus className="h-3 w-3" /> Jana Pautan
            </Button>
          )}
        </div>

        {endpoints.length === 0 ? (
          <p className="px-5 py-8 text-center text-sm text-zinc-400">
            Tiada pautan awam dijana lagi.{canWrite && " Klik \"Jana Pautan\" untuk mencipta satu."}
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b bg-zinc-50/40 text-xs font-semibold text-zinc-500 uppercase">
                  <th className="px-4 py-2.5 text-left w-36">Label</th>
                  <th className="px-4 py-2.5 text-left">URL</th>
                  <th className="px-4 py-2.5 text-left w-36">Akses</th>
                  <th className="px-4 py-2.5 text-left w-20">Status</th>
                  <th className="px-4 py-2.5 w-24" />
                </tr>
              </thead>
              <tbody>
                {endpoints.map(ep => (
                  <EndpointRow
                    key={ep.id} ep={ep} eventId={event.id}
                    onDelete={id => setEndpoints(p => p.filter(e => e.id !== id))}
                    onStatusChange={(id, status) => setEndpoints(p => p.map(e => e.id === id ? { ...e, status } : e))}
                  />
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Download dialog */}
      <Dialog open={showDownload} onOpenChange={o => { if (!o) setShowDownload(false); }}>
        <DialogContent className="max-w-md w-[calc(100%-2rem)]">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-rose-700">
              <FileDown className="h-4 w-4" /> Muat Turun Keputusan
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-5 py-2 px-4">
            {/* Section 1: Competition scope */}
            <div>
              <p className="text-xs font-semibold text-zinc-500 uppercase tracking-wide mb-2">Pertandingan</p>
              <div className="flex gap-2">
                {(["all", "select"] as const).map((v) => (
                  <button key={v} type="button"
                    onClick={() => setDlCompScope(v)}
                    className={cn(
                      "px-3 py-1 rounded-full text-xs font-medium border transition-colors",
                      dlCompScope === v
                        ? "bg-rose-600 text-white border-rose-600"
                        : "bg-white text-zinc-500 border-zinc-200 hover:border-rose-300 hover:text-rose-600"
                    )}>
                    {v === "all" ? "Semua" : "Pilih"}
                  </button>
                ))}
              </div>
              {dlCompScope === "select" && (
                <div className="mt-2">
                  <div className="max-h-48 overflow-y-auto border rounded-lg divide-y text-sm">
                    {competitionRankings.map(c => (
                      <label key={c.id} className="flex items-center gap-2.5 px-3 py-2 cursor-pointer hover:bg-zinc-50">
                        <input type="checkbox"
                          checked={dlSelectedComps.has(c.id)}
                          onChange={e => {
                            setDlSelectedComps(prev => {
                              const next = new Set(prev);
                              if (e.target.checked) next.add(c.id); else next.delete(c.id);
                              return next;
                            });
                          }}
                          className="rounded border-zinc-300" />
                        <span className="text-zinc-700">
                          <span className="font-mono text-rose-600 mr-1">{c.code}</span>
                          — {c.name}
                        </span>
                      </label>
                    ))}
                  </div>
                  <div className="flex gap-3 mt-1.5">
                    <button type="button" className="text-[11px] text-rose-600 hover:underline"
                      onClick={() => setDlSelectedComps(new Set(competitionRankings.map(c => c.id)))}>
                      Pilih Semua
                    </button>
                    <button type="button" className="text-[11px] text-zinc-400 hover:underline"
                      onClick={() => setDlSelectedComps(new Set())}>
                      Nyahpilih Semua
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* Section 2: Ranked by — only shown if any competition has stateGroups or gradeGroups */}
            {competitionRankings.some(c => c.stateGroups.length > 0 || (c.gradeGroups?.length ?? 0) > 0) && (
              <div>
                <p className="text-xs font-semibold text-zinc-500 uppercase tracking-wide mb-2">Susun Mengikut</p>
                <div className="flex flex-wrap gap-2">
                  {([["config", "Ikut konfigurasi"], ["national", "Kebangsaan"], ["state", "Negeri"], ["grade", "Darjah / Tingkatan"]] as const)
                    .filter(([v]) => v !== "grade" || competitionRankings.some(c => (c.gradeGroups?.length ?? 0) > 0))
                    .filter(([v]) => v !== "state" || competitionRankings.some(c => c.stateGroups.length > 0))
                    .map(([v, label]) => (
                    <button key={v} type="button"
                      onClick={() => setDlRankedBy(v)}
                      className={cn(
                        "px-3 py-1 rounded-full text-xs font-medium border transition-colors",
                        dlRankedBy === v
                          ? "bg-rose-600 text-white border-rose-600"
                          : "bg-white text-zinc-500 border-zinc-200 hover:border-rose-300 hover:text-rose-600"
                      )}>
                      {label}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowDownload(false)} disabled={downloading}>Batal</Button>
            <Button
              onClick={handleDownload}
              disabled={downloading || (dlCompScope === "select" && dlSelectedComps.size === 0)}
              className="bg-rose-600 hover:bg-rose-700 text-white gap-1.5">
              {downloading
                ? <Loader2 className="h-4 w-4 animate-spin" />
                : <Download className="h-4 w-4" />}
              Muat Turun
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Create endpoint dialog */}
      <Dialog open={showCreate} onOpenChange={o => { if (!o) setShowCreate(false); }}>
        <DialogContent className="max-w-sm w-[calc(100%-2rem)]">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-rose-700">
              <Globe className="h-4 w-4" /> Jana Pautan Keputusan
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-2 px-4">
            <div>
              <Label className="text-xs">Label (pilihan)</Label>
              <Input value={createLabel} onChange={e => setCreateLabel(e.target.value)}
                placeholder="cth. Keputusan Akhir, Separuh Akhir…"
                className="mt-1 h-8 text-sm" onKeyDown={e => e.key === "Enter" && handleCreate()} />
            </div>
            <label className="flex items-center gap-2 cursor-pointer select-none">
              <input type="checkbox" checked={requirePasscode} onChange={e => setRequirePasscode(e.target.checked)}
                className="rounded" />
              <span className="text-sm text-zinc-700">Lindungi dengan passcode</span>
            </label>
            <p className="text-[10px] text-zinc-400">URL unik akan dijana secara automatik. Hasil semasa diperoleh daripada markah penghakiman.</p>
            {createErr && <p className="text-xs text-red-500">{createErr}</p>}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowCreate(false)} disabled={creating}>Batal</Button>
            <Button onClick={handleCreate} disabled={creating} className="bg-rose-600 hover:bg-rose-700 text-white gap-1.5">
              {creating ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
              Jana
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
