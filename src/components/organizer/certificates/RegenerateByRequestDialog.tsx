"use client";

import { useEffect, useState } from "react";
import { CheckCircle2, Loader2, Search, X, AlertTriangle, Users, User } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";

// "Regenerate by request": a chosen contingent's or participant's certificates
// from the ticked generators only — e.g. a school asking again after a name fix.

export type RegenJob = { id: string; templateName: string; source: string; sourceLabel: string; eventName: string | null; label?: string };

type ContingentHit = { id: string; name: string; shortName: string | null; stateName: string | null; participants: number };
type ParticipantHit = { id: string; name: string; ic: string | null; contingentId: string; contingentName: string };
type Target = { kind: "contingent"; id: string; name: string; sub: string } | { kind: "participant"; id: string; name: string; sub: string };
type Outcome = { matched: number; created: number; skipped: number; updated: number } | { error: string };

const API = "/api/v2/organizer/certificates/generator/targeted";
const fmt = (n: number) => n.toLocaleString("ms-MY");

export function RegenerateByRequestDialog({ jobs, onClose }: { jobs: RegenJob[]; onClose: (changed: boolean) => void }) {
  const [kind, setKind] = useState<"contingent" | "participant">("contingent");
  const [q, setQ] = useState("");
  const [searching, setSearching] = useState(false);
  const [hits, setHits] = useState<{ contingents: ContingentHit[]; participants: ParticipantHit[] }>({ contingents: [], participants: [] });
  const [target, setTarget] = useState<Target | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [refresh, setRefresh] = useState(false);
  const [running, setRunning] = useState<string | null>(null);
  const [outcomes, setOutcomes] = useState<Record<string, Outcome>>({});
  const done = Object.keys(outcomes).length > 0 && !running;

  useEffect(() => {
    if (target || q.trim().length < 2) return;
    const t = setTimeout(async () => {
      setSearching(true);
      try {
        const r = await fetch(`${API}?q=${encodeURIComponent(q.trim())}`, { cache: "no-store" });
        if (r.ok) setHits(await r.json());
      } finally { setSearching(false); }
    }, 300);
    return () => clearTimeout(t);
  }, [q, target]);

  async function run() {
    if (!target) return;
    setOutcomes({});
    for (const job of jobs.filter(j => picked.has(j.id))) {
      setRunning(job.id);
      try {
        const r = await fetch(API, {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ jobId: job.id, refresh, ...(target.kind === "contingent" ? { contingentId: target.id } : { participantId: target.id }) }),
        });
        const j = await r.json();
        setOutcomes(p => ({ ...p, [job.id]: r.ok ? j : { error: j.error ?? "Gagal" } }));
      } catch {
        setOutcomes(p => ({ ...p, [job.id]: { error: "Gagal" } }));
      }
    }
    setRunning(null);
  }

  const list = kind === "contingent" ? hits.contingents : hits.participants;
  const toggle = (id: string) => setPicked(p => { const n = new Set(p); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const totals = Object.values(outcomes).reduce((s, o) => "error" in o ? s : { created: s.created + o.created, updated: s.updated + o.updated, matched: s.matched + o.matched }, { created: 0, updated: 0, matched: 0 });

  return (
    <Dialog open onOpenChange={o => { if (!o && !running) onClose(Object.keys(outcomes).length > 0); }}>
      <DialogContent className="max-w-2xl w-[calc(100%-2rem)]">
        <DialogHeader>
          <DialogTitle>Regenerate by request</DialogTitle>
          <DialogDescription>
            Jana sijil bagi satu kontinjen atau satu peserta sahaja, daripada penjana yang dipilih. Sijil sedia ada dilangkau
            melainkan &ldquo;Kemas kini sijil sedia ada&rdquo; ditandakan (nombor siri kekal).
          </DialogDescription>
        </DialogHeader>

        <div className="max-h-[65vh] space-y-4 overflow-y-auto px-6 pt-4">
          {/* 1. Target */}
          <div className="space-y-2">
            <p className="text-xs font-semibold uppercase tracking-wide text-zinc-500">1. Penerima</p>
            {target ? (
              <div className="flex items-center gap-3 rounded-lg border border-sky-200 bg-sky-50 px-3 py-2">
                {target.kind === "contingent" ? <Users className="h-4 w-4 text-sky-700" /> : <User className="h-4 w-4 text-sky-700" />}
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-zinc-800">{target.name}</p>
                  <p className="truncate text-[11px] text-zinc-500">{target.kind === "contingent" ? "Kontinjen" : "Peserta"} · {target.sub}</p>
                </div>
                <button type="button" disabled={!!running} onClick={() => { setTarget(null); setOutcomes({}); }}
                  className="rounded p-1 text-zinc-400 hover:bg-white hover:text-zinc-700 disabled:opacity-40" title="Tukar penerima">
                  <X className="h-4 w-4" />
                </button>
              </div>
            ) : (
              <>
                <div className="flex items-center gap-2">
                  <div className="inline-flex rounded-lg border bg-white p-0.5 text-xs">
                    {([["contingent", "Kontinjen"], ["participant", "Peserta"]] as const).map(([v, l]) => (
                      <button key={v} type="button" onClick={() => setKind(v)}
                        className={cn("rounded-md px-3 py-1 font-medium", kind === v ? "bg-zinc-800 text-white" : "text-zinc-500 hover:bg-zinc-100")}>
                        {l}
                      </button>
                    ))}
                  </div>
                  <div className="relative flex-1">
                    <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-zinc-400" />
                    <input value={q} onChange={e => setQ(e.target.value)} autoFocus
                      placeholder={kind === "contingent" ? "Cari nama kontinjen / sekolah…" : "Cari nama atau no. IC peserta…"}
                      className="h-9 w-full rounded-md border bg-white pl-8 pr-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-sky-200" />
                  </div>
                </div>
                {q.trim().length >= 2 && (
                  <div className="max-h-48 divide-y overflow-y-auto rounded-lg border">
                    {searching && <p className="px-3 py-2 text-xs text-zinc-400"><Loader2 className="mr-1 inline h-3 w-3 animate-spin" /> Mencari…</p>}
                    {!searching && list.length === 0 && <p className="px-3 py-2 text-xs text-zinc-400">Tiada padanan.</p>}
                    {kind === "contingent"
                      ? hits.contingents.map(c => (
                          <button key={c.id} type="button" className="block w-full px-3 py-2 text-left hover:bg-zinc-50"
                            onClick={() => setTarget({ kind: "contingent", id: c.id, name: c.name, sub: [c.stateName, `${fmt(c.participants)} peserta`].filter(Boolean).join(" · ") })}>
                            <p className="text-sm text-zinc-800">{c.name}</p>
                            <p className="text-[11px] text-zinc-500">{[c.shortName, c.stateName, `${fmt(c.participants)} peserta`].filter(Boolean).join(" · ")}</p>
                          </button>
                        ))
                      : hits.participants.map(p => (
                          <button key={p.id} type="button" className="block w-full px-3 py-2 text-left hover:bg-zinc-50"
                            onClick={() => setTarget({ kind: "participant", id: p.id, name: p.name, sub: [p.ic, p.contingentName].filter(Boolean).join(" · ") })}>
                            <p className="text-sm text-zinc-800">{p.name}</p>
                            <p className="text-[11px] text-zinc-500">{[p.ic, p.contingentName].filter(Boolean).join(" · ")}</p>
                          </button>
                        ))}
                  </div>
                )}
              </>
            )}
          </div>

          {/* 2. Generators */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <p className="text-xs font-semibold uppercase tracking-wide text-zinc-500">2. Penjana</p>
              <div className="flex gap-3 text-[11px]">
                <button type="button" className="text-sky-700 hover:underline" onClick={() => setPicked(new Set(jobs.map(j => j.id)))}>Pilih semua</button>
                <button type="button" className="text-zinc-400 hover:underline" onClick={() => setPicked(new Set())}>Nyahpilih</button>
              </div>
            </div>
            <div className="max-h-64 divide-y overflow-y-auto rounded-lg border">
              {jobs.map(j => {
                const o = outcomes[j.id];
                return (
                  <label key={j.id} className="flex cursor-pointer items-start gap-2.5 px-3 py-2 hover:bg-zinc-50">
                    <input type="checkbox" className="mt-0.5 rounded border-zinc-300" checked={picked.has(j.id)} disabled={!!running} onChange={() => toggle(j.id)} />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm text-zinc-800">{j.label || j.templateName}</p>
                      <p className="truncate text-[11px] text-zinc-500">
                        {[j.label ? j.templateName : null, j.sourceLabel, j.eventName].filter(Boolean).join(" · ")}
                      </p>
                    </div>
                    <span className="shrink-0 text-[11px]">
                      {running === j.id ? <Loader2 className="h-3.5 w-3.5 animate-spin text-zinc-400" />
                        : !o ? null
                        : "error" in o ? <span className="text-red-600">{o.error}</span>
                        : o.matched === 0 ? <span className="text-zinc-400">tiada penerima</span>
                        : <span className="text-emerald-700">{fmt(o.created)} baharu{o.updated ? ` · ${fmt(o.updated)} dikemas kini` : ""}{o.skipped ? ` · ${fmt(o.skipped)} sedia ada` : ""}</span>}
                    </span>
                  </label>
                );
              })}
            </div>
          </div>

          <label className="flex items-center gap-2 text-xs text-zinc-600">
            <input type="checkbox" checked={refresh} disabled={!!running} onChange={e => setRefresh(e.target.checked)} className="rounded border-zinc-300" />
            Kemas kini sijil sedia ada (nama, sekolah, kedudukan dsb. daripada data semasa; nombor siri kekal)
          </label>

          {done && (
            <p className={cn("flex items-center gap-1.5 text-xs", totals.matched ? "text-emerald-700" : "text-amber-700")}>
              {totals.matched ? <CheckCircle2 className="h-3.5 w-3.5" /> : <AlertTriangle className="h-3.5 w-3.5" />}
              {totals.matched
                ? `Selesai · ${fmt(totals.created)} sijil baharu${totals.updated ? ` · ${fmt(totals.updated)} dikemas kini` : ""}`
                : "Penerima ini tiada dalam penjana yang dipilih."}
            </p>
          )}
        </div>

        <DialogFooter>
          <Button variant="outline" disabled={!!running} onClick={() => onClose(Object.keys(outcomes).length > 0)}>Tutup</Button>
          <Button onClick={run} disabled={!target || picked.size === 0 || !!running}>
            {running ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : null}
            Jana {picked.size ? `(${picked.size} penjana)` : ""}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
