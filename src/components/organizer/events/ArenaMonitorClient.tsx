"use client";

import { Fragment, useEffect, useState } from "react";
import Link from "next/link";
import { AlertTriangle, ArrowLeft, Flag, Joystick, Loader2, Plane, RefreshCw, Search, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { ArenaKind, ArenaMonitorCompetition, ArenaMonitorTeam } from "@/lib/arena-score-sync";
import { OnlineJudgingPanel, type OnlinePanelSource } from "@/components/organizer/events/OnlineJudgingPanel";

// Pantauan Pertandingan Dalam Talian → Eptim FC-1 / Eptim Drone: per linked
// competition of the event, the teams (or participants) registered on each
// challenge, with their status and best score from the partner, plus the
// judging template + "Selaraskan keputusan" panel shared with Eptim CSI.

type EventInfo = { id: string; name: string; slug: string };

const KIND: Record<ArenaKind, { title: string; Icon: typeof Joystick; panel: OnlinePanelSource }> = {
  fc1: {
    title: "Eptim FC-1", Icon: Joystick,
    panel: { resultsPath: "fc1-results", name: "Eptim FC-1", labels: { short: "FC-1", item: "cabaran" } },
  },
  drone: {
    title: "Eptim Drone", Icon: Plane,
    panel: { resultsPath: "drone-results", name: "Eptim Drone", labels: { short: "Drone", item: "cabaran" } },
  },
};

const STATUS: Record<string, { label: string; cls: string }> = {
  none:      { label: "Belum main",   cls: "bg-zinc-100 text-zinc-500" },
  attempted: { label: "Belum selesai", cls: "bg-sky-50 text-sky-700" },
  completed: { label: "Selesai",      cls: "bg-emerald-50 text-emerald-700" },
};
const STATUS_ORDER = ["completed", "attempted", "none"];

const OUTCOME: Record<string, string> = {
  completed: "selesai", failed: "gagal", aborted: "dibatalkan", surrender: "menyerah", "time-ended": "masa tamat",
};

function fmtWhen(d: string | null | undefined) {
  return d ? new Date(d).toLocaleString("ms-MY", { dateStyle: "medium", timeStyle: "short" }) : "—";
}

function fmtSeconds(s: number | null | undefined) {
  if (s == null) return null;
  const m = Math.floor(s / 60), sec = s - m * 60;
  return m ? `${m}m ${sec.toFixed(1).padStart(4, "0")}s` : `${sec.toFixed(2)}s`;
}

/**
 * MT-side ranking of one challenge: only completed results are ranked — higher
 * score first, then the shorter run; teams equal on both share a rank (1, 1, 3).
 */
function rankTeams(list: ArenaMonitorTeam[], cid: string): Map<string, number> {
  const t = (x: ArenaMonitorTeam) => x.progress[cid]?.elapsedSeconds ?? Number.MAX_SAFE_INTEGER;
  const done = list
    .filter(x => x.progress[cid]?.status === "completed" && x.progress[cid]?.score != null)
    .sort((a, b) => (b.progress[cid]!.score! - a.progress[cid]!.score!) || (t(a) - t(b)));
  const ranks = new Map<string, number>();
  done.forEach((x, i) => {
    const prev = done[i - 1];
    const tied = prev && prev.progress[cid]!.score === x.progress[cid]!.score && t(prev) === t(x);
    ranks.set(x.teamId, tied ? ranks.get(prev.teamId)! : i + 1);
  });
  return ranks;
}

const RANK_CLS = ["bg-amber-400 text-white", "bg-zinc-400 text-white", "bg-orange-400 text-white"];

function ChallengeTable({ teams, cid }: { teams: ArenaMonitorTeam[]; cid: string }) {
  const [q, setQ] = useState("");
  const [status, setStatus] = useState<string | null>(null);
  const [state, setState] = useState("");
  const [scope, setScope] = useState<"national" | "state">("national");
  const listed = teams.filter(t => t.registeredAt[cid] || t.progress[cid]);
  const statusOf = (t: ArenaMonitorTeam) => t.progress[cid]?.status ?? "none";
  const stateKey = (t: ArenaMonitorTeam) => t.stateName ?? "—";
  const stateCounts = new Map<string, number>();
  for (const t of listed) stateCounts.set(stateKey(t), (stateCounts.get(stateKey(t)) ?? 0) + 1);
  const states = [...stateCounts.keys()].sort((a, b) => a === "—" ? 1 : b === "—" ? -1 : a.localeCompare(b));
  const inState = listed.filter(t => !state || stateKey(t) === state);
  const counts = Object.fromEntries(STATUS_ORDER.map(s => [s, inState.filter(t => statusOf(t) === s).length]));
  // Ranks over every listed team of the scope, before filters, so filtering never changes a rank.
  const ranks = new Map<string, number>();
  if (scope === "national") rankTeams(listed, cid).forEach((r, id) => ranks.set(id, r));
  else for (const s of states) rankTeams(listed.filter(t => stateKey(t) === s), cid).forEach((r, id) => ranks.set(id, r));

  const ql = q.trim().toLowerCase();
  const rows = inState
    .filter(t => !status || statusOf(t) === status)
    .filter(t => !ql || [t.teamName, t.contingentName, t.stateName ?? "", ...t.players].some(v => v.toLowerCase().includes(ql)))
    .sort((a, b) =>
      (ranks.get(a.teamId) ?? Number.MAX_SAFE_INTEGER) - (ranks.get(b.teamId) ?? Number.MAX_SAFE_INTEGER)
      || STATUS_ORDER.indexOf(statusOf(a)) - STATUS_ORDER.indexOf(statusOf(b))
      || a.teamName.localeCompare(b.teamName));
  const groups = scope === "national"
    ? [{ key: "", rows }]
    : states.map(s => ({ key: s, rows: rows.filter(t => stateKey(t) === s) })).filter(g => g.rows.length > 0);

  return (
    <>
      <div className="px-5 py-3 border-b flex items-center gap-2 flex-wrap">
        <div className="inline-flex rounded-lg border p-0.5 bg-zinc-50" role="group" aria-label="Kedudukan">
          {([["national", "Kebangsaan"], ["state", "Ikut Negeri"]] as const).map(([v, label]) => (
            <button key={v} onClick={() => setScope(v)}
              className={cn("text-[11px] font-semibold px-2.5 py-1 rounded-md transition-colors",
                scope === v ? "bg-white text-indigo-700 shadow-sm" : "text-zinc-500 hover:text-zinc-700")}>
              {label}
            </button>
          ))}
        </div>
        <div className="relative flex-1 min-w-56 max-w-sm">
          <Search className="absolute left-2.5 top-2 h-3.5 w-3.5 text-zinc-400 pointer-events-none" />
          <input value={q} onChange={e => setQ(e.target.value)} placeholder="Cari pasukan, peserta, kontingen, negeri…"
            className="w-full pl-8 pr-7 py-1.5 text-xs border rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-indigo-200" />
          {q && (
            <button onClick={() => setQ("")} className="absolute right-2 top-1.5 text-zinc-400 hover:text-zinc-600"><X className="h-3.5 w-3.5" /></button>
          )}
        </div>
        <select value={state} onChange={e => setState(e.target.value)}
          className={cn("py-1.5 pl-2 pr-7 text-xs border rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-indigo-200",
            state && "border-indigo-300 text-indigo-700")}>
          <option value="">Semua negeri · {listed.length}</option>
          {states.map(s => <option key={s} value={s}>{s === "—" ? "Tiada negeri" : s} · {stateCounts.get(s)}</option>)}
        </select>
        <div className="flex items-center gap-1 flex-wrap">
          <button onClick={() => setStatus(null)}
            className={cn("text-[11px] px-2 py-0.5 rounded-full border", !status ? "bg-zinc-800 text-white border-zinc-800" : "text-zinc-500 hover:bg-zinc-50")}>
            Semua · {inState.length}
          </button>
          {STATUS_ORDER.map(s => (
            <button key={s} onClick={() => setStatus(status === s ? null : s)}
              className={cn("text-[11px] px-2 py-0.5 rounded-full border",
                status === s ? "bg-zinc-800 text-white border-zinc-800" : cn(STATUS[s].cls, "border-transparent hover:opacity-80"))}>
              {STATUS[s].label} · {counts[s]}
            </button>
          ))}
        </div>
      </div>
      {rows.length === 0 ? (
        <p className="px-5 py-10 text-center text-sm text-zinc-400">
          {listed.length === 0 ? "Belum ada pasukan berdaftar untuk cabaran ini." : "Tiada pasukan sepadan."}
        </p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b bg-zinc-50/60 text-[11px] font-medium text-zinc-500">
                <th className="px-3 py-2 text-left w-14">{scope === "national" ? "Kedudukan" : "Kdd. Negeri"}</th>
                <th className="px-3 py-2 text-left">Pasukan / Peserta</th>
                <th className="px-3 py-2 text-left">Kontingen</th>
                <th className="px-3 py-2 text-left w-28">Negeri</th>
                <th className="px-3 py-2 text-left w-36">Didaftarkan</th>
                <th className="px-3 py-2 text-left w-32">Status</th>
                <th className="px-3 py-2 text-right w-24">Markah</th>
                <th className="px-3 py-2 text-right w-24">Masa</th>
                <th className="px-3 py-2 text-left w-36">Selesai</th>
              </tr>
            </thead>
            <tbody>
              {groups.map(g => (
                <Fragment key={g.key || "__all"}>
                  {scope === "state" && (
                    <tr className="bg-zinc-100 border-b">
                      <td colSpan={9} className="px-3 py-1.5 text-[11px] font-bold text-zinc-600 uppercase tracking-wide">
                        {g.key === "—" ? "Tiada negeri" : g.key}
                        <span className="ml-2 font-normal normal-case text-zinc-400">
                          {stateCounts.get(g.key)} pasukan · {listed.filter(t => stateKey(t) === g.key && ranks.has(t.teamId)).length} selesai
                        </span>
                      </td>
                    </tr>
                  )}
                  {g.rows.map(t => {
                    const p = t.progress[cid];
                    const st = STATUS[statusOf(t)];
                    const rank = ranks.get(t.teamId);
                    const others = t.players.filter(n => n !== t.teamName);
                    return (
                      <tr key={t.teamId} className="border-b last:border-0 hover:bg-zinc-50/60">
                        <td className="px-3 py-2 text-xs tabular-nums">
                          {rank == null ? <span className="text-zinc-300">—</span> : (
                            <span className={cn("inline-flex min-w-6 h-6 px-1.5 items-center justify-center rounded-full font-bold",
                              RANK_CLS[rank - 1] ?? "bg-zinc-100 text-zinc-600")}>{rank}</span>
                          )}
                        </td>
                        <td className="px-3 py-2">
                          <span className="font-medium text-zinc-800">{t.teamName}</span>
                          {others.length > 0 && <span className="block text-[11px] text-zinc-400">{others.join(", ")}</span>}
                          {!t.hasAccount && <span className="block text-[10px] text-amber-600">Tiada akaun platform</span>}
                        </td>
                        <td className="px-3 py-2 text-zinc-600">{t.contingentName}</td>
                        <td className="px-3 py-2 text-xs text-zinc-600">{t.stateName ?? "—"}</td>
                        <td className="px-3 py-2 text-[11px] text-zinc-500">
                          {t.registeredAt[cid] ? fmtWhen(t.registeredAt[cid]) : <span className="text-amber-600" title="Ada keputusan, tetapi tiada pendaftaran cabaran dalam MT">Tidak berdaftar</span>}
                        </td>
                        <td className="px-3 py-2">
                          <span className={cn("text-[10px] font-semibold px-2 py-0.5 rounded-full", st.cls)}>{st.label}</span>
                          {p && p.attempts > 0 && <span className="ml-1 text-[10px] text-zinc-400" title="Bilangan percubaan">×{p.attempts}</span>}
                          {p?.lastOutcome && p.status !== "completed" && (
                            <span className="block text-[10px] text-zinc-400">terakhir: {OUTCOME[p.lastOutcome] ?? p.lastOutcome}</span>
                          )}
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums text-zinc-800">
                          {p?.score != null ? <>{p.score}{p.maxScore != null && <span className="text-zinc-400">/{p.maxScore}</span>}</> : "—"}
                        </td>
                        <td className="px-3 py-2 text-right text-[11px] tabular-nums text-zinc-500">{fmtSeconds(p?.elapsedSeconds) ?? "—"}</td>
                        <td className="px-3 py-2 text-[11px] text-zinc-500">{p?.completedAt ? fmtWhen(p.completedAt) : "—"}</td>
                      </tr>
                    );
                  })}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

function CompetitionPanel({ comp, eventId, kind }: { comp: ArenaMonitorCompetition; eventId: string; kind: ArenaKind }) {
  const [cid, setCid] = useState<string | null>(comp.challenges[0]?.id ?? null);
  const active = comp.challenges.find(c => c.id === cid) ?? comp.challenges[0];
  const k = KIND[kind];

  return (
    <div className="rounded-xl border bg-white shadow-sm overflow-hidden">
      <div className="px-5 py-3 border-b bg-zinc-50 space-y-1">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="font-mono text-xs text-zinc-400">{comp.code}</span>
          <h2 className="text-sm font-semibold text-zinc-800">{comp.name}</h2>
          <span className="text-[10px] font-semibold px-1.5 py-px rounded bg-emerald-50 text-emerald-700">
            {k.title} · {comp.challenges.length} cabaran
          </span>
        </div>
        <p className="text-[11px] text-zinc-500">
          {comp.teamsInEvent} pasukan dalam acara · {comp.teamsWithAccount} mempunyai akaun {k.title} · {comp.teams.length} berdaftar atau bermain sekurang-kurangnya satu cabaran
          {comp.unmatched > 0 && <span className="text-amber-700"> · {comp.unmatched} pemain tidak sepadan dengan pasukan pertandingan ini</span>}
        </p>
      </div>

      {/* Judging template + sync of the results into judging scores */}
      <OnlineJudgingPanel eventId={eventId} ecId={comp.ecId} source={k.panel} />

      {comp.error && (
        <p className="px-5 py-3 text-sm text-red-600 flex items-center gap-2 border-b"><AlertTriangle className="h-4 w-4 shrink-0" />{comp.error}</p>
      )}
      {comp.challenges.length === 0 ? (
        <p className="px-5 py-6 text-sm text-zinc-400">Tiada cabaran dipilih untuk pertandingan ini.</p>
      ) : (
        <>
          <div className="px-5 py-3 border-b flex items-center gap-2 flex-wrap">
            <Flag className="h-4 w-4 text-zinc-400" />
            {comp.challenges.map(c => (
              <button key={c.id} onClick={() => setCid(c.id)}
                title={`${c.registered} berdaftar · ${c.played} bermain`}
                className={cn("text-xs px-3 py-1 rounded-full font-medium transition-colors inline-flex items-center gap-1.5",
                  active?.id === c.id ? "bg-indigo-600 text-white" : "bg-zinc-100 text-zinc-600 hover:bg-zinc-200")}>
                {c.name}
                <span className={cn("text-[10px] px-1.5 rounded-full", active?.id === c.id ? "bg-white/20" : "bg-white text-zinc-500")}>{c.registered}</span>
              </button>
            ))}
          </div>
          {active && <ChallengeTable key={active.id} teams={comp.teams} cid={active.id} />}
        </>
      )}
    </div>
  );
}

type Data = { competitions: ArenaMonitorCompetition[]; keyEventId: string | null; keyError: string | null; fetchedAt: string };

export function ArenaMonitorClient({ kind, event }: { kind: ArenaKind; event: EventInfo }) {
  const k = KIND[kind];
  const url = `/api/v2/organizer/events/${event.id}/eptim-${kind}`;
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [activeEc, setActiveEc] = useState<string | null>(null);
  const [nonce, setNonce] = useState(0);

  useEffect(() => {
    let alive = true;
    fetch(url, { cache: "no-store" })
      .then(async r => { const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error ?? `Gagal memuatkan data ${k.title}.`); return j; })
      .then(j => { if (alive) { setData(j); setError(""); } })
      .catch(e => { if (alive) setError(e instanceof Error ? e.message : "Gagal"); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [url, k.title, nonce]);

  const reload = () => { setLoading(true); setNonce(n => n + 1); };
  const comps = data?.competitions ?? [];
  const active = comps.find(c => c.ecId === activeEc) ?? comps[0];

  return (
    <div className="p-6 max-w-6xl mx-auto space-y-5">
      <div className="flex items-center gap-3">
        <Link href={`/organizer/events/${event.slug}/manage`}
          className="flex items-center gap-1.5 text-xs text-zinc-400 hover:text-zinc-700 transition-colors shrink-0">
          <ArrowLeft className="h-3.5 w-3.5" /> Kembali
        </Link>
        <div className="flex-1">
          <div className="flex items-center gap-2">
            <k.Icon className="h-5 w-5 text-emerald-600" />
            <h1 className="text-xl font-bold text-zinc-900">{k.title}</h1>
          </div>
          <p className="text-sm text-zinc-500">{event.name} · Pantauan Pertandingan Dalam Talian</p>
        </div>
        <div className="flex items-center gap-2 text-[11px] text-zinc-400">
          {data && <span>Dikemas kini {fmtWhen(data.fetchedAt)}</span>}
          <Button size="sm" variant="outline" onClick={reload} disabled={loading} className="h-7 text-xs gap-1">
            {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />} Muat semula
          </Button>
        </div>
      </div>

      {error && <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-600">{error}</p>}

      {!data && loading && (
        <div className="rounded-xl border bg-white py-16 flex flex-col items-center gap-2 text-sm text-zinc-400">
          <Loader2 className="h-6 w-6 animate-spin" /> Memuatkan pendaftaran dan keputusan daripada {k.title}…
        </div>
      )}

      {data && comps.length === 0 && (
        <p className="rounded-xl border bg-white px-5 py-10 text-center text-sm text-zinc-400">Tiada pertandingan acara ini disepadukan dengan {k.title}.</p>
      )}

      {comps.length > 1 && (
        <div className="flex gap-1 flex-wrap">
          {comps.map(c => (
            <button key={c.ecId} onClick={() => setActiveEc(c.ecId)}
              className={cn("text-xs px-3 py-1.5 rounded-lg font-medium border transition-colors",
                active?.ecId === c.ecId ? "bg-indigo-600 text-white border-indigo-600" : "bg-white text-zinc-600 hover:bg-zinc-50")}>
              <span className="font-mono mr-1 opacity-70">{c.code}</span>{c.name}
              <span className="ml-1.5 opacity-70">({c.teams.length})</span>
            </button>
          ))}
        </div>
      )}

      {active && <CompetitionPanel key={active.ecId} comp={active} eventId={event.id} kind={kind} />}
    </div>
  );
}
