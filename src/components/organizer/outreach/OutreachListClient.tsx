"use client";

import { useCallback, useMemo, useState } from "react";
import Link from "next/link";
import { MapPin, MapPinOff, Pencil, Plus, Search, Trash2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import {
  MODE_LABEL, OUTREACH_STATUSES, STATUS_LABEL, outreachDateLabel, type OutreachRow, type OutreachStatusKey,
} from "@/lib/outreach/shared";
import { STATUS_CLS, api, btnPrimary, errText, inputCls } from "./ui";

const norm = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "");

export function OutreachListClient({ canDelete, initial }: { canDelete: boolean; initial: OutreachRow[] }) {
  const [rows, setRows] = useState<OutreachRow[]>(initial);
  const [error, setError] = useState("");
  const [q, setQ] = useState("");
  const [status, setStatus] = useState<"" | OutreachStatusKey>("");
  const [state, setState] = useState("");
  const [del, setDel] = useState<OutreachRow | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try { setRows((await api<{ outreach: OutreachRow[] }>("/api/v2/organizer/outreach")).outreach); }
    catch (e) { setError(errText(e)); }
  }, []);

  const states = useMemo(
    () => [...new Set(rows.map((r) => r.state).filter((s): s is string => !!s))].sort(),
    [rows],
  );

  const list = useMemo(() => {
    const terms = norm(q).split(/\s+/).filter(Boolean);
    return rows.filter((r) => {
      if (status && r.status !== status) return false;
      if (state && r.state !== state) return false;
      if (!terms.length) return true;
      const hay = norm([
        r.programName, r.location, r.outreachType, r.organizedBy, r.activities, r.vip, r.address, r.city, r.state,
        r.dateText, r.targetGroups.join(" "),
      ].filter(Boolean).join(" "));
      return terms.every((t) => hay.includes(t));
    });
  }, [rows, q, status, state]);

  const totals = useMemo(() => ({
    participants: list.reduce((n, r) => n + (r.participantCount ?? 0), 0),
    located: list.filter((r) => r.latitude != null).length,
  }), [list]);

  async function remove(row: OutreachRow) {
    setBusy(true); setError("");
    try { await api(`/api/v2/organizer/outreach/${row.id}`, "DELETE"); }
    catch (e) { setError(errText(e)); }
    setBusy(false); setDel(null);
    await load();
  }

  return (
    <div className="mx-auto max-w-7xl space-y-5 p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-zinc-900">Outreach</h1>
          <p className="text-sm text-zinc-500">
            School outreach, teacher training, Mini Techlympics and other programmes run outside the events.
          </p>
        </div>
        <Link href="/organizer/events/outreach/new" className={btnPrimary}><Plus className="h-4 w-4" />Tambah outreach</Link>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-64 flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400" />
          <input
            value={q} onChange={(e) => setQ(e.target.value)} placeholder="Cari program, lokasi, anjuran, aktiviti…"
            className={cn(inputCls, "pl-9")} aria-label="Cari outreach"
          />
        </div>
        <select value={status} onChange={(e) => setStatus(e.target.value as "" | OutreachStatusKey)} className={cn(inputCls, "w-auto")} aria-label="Status">
          <option value="">Semua status</option>
          {OUTREACH_STATUSES.map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
        </select>
        <select value={state} onChange={(e) => setState(e.target.value)} className={cn(inputCls, "w-auto")} aria-label="Negeri">
          <option value="">Semua negeri</option>
          {states.map((s) => <option key={s} value={s}>{s}</option>)}
        </select>
      </div>

      {error && <p role="alert" className="rounded-md bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p>}

      {rows.length === 0 ? (
        <p className="rounded-lg border bg-white p-10 text-center text-sm text-zinc-500">No outreach records yet. Add the first one.</p>
      ) : (
        <>
          <p className="text-xs text-zinc-500">
            {list.length} of {rows.length} records · {totals.participants.toLocaleString("en-MY")} participants · {totals.located} on the map
          </p>
          <div className="overflow-x-auto rounded-lg border bg-white">
            <table className="w-full text-sm">
              <thead className="border-b bg-zinc-50 text-left text-xs text-zinc-500">
                <tr>
                  <th className="px-3 py-2 font-medium">Tarikh</th>
                  <th className="px-3 py-2 font-medium">Program</th>
                  <th className="px-3 py-2 font-medium">Jenis</th>
                  <th className="px-3 py-2 font-medium">Negeri</th>
                  <th className="px-3 py-2 font-medium">Status</th>
                  <th className="px-3 py-2 text-right font-medium">Peserta</th>
                  <th className="px-3 py-2" />
                </tr>
              </thead>
              <tbody className="divide-y">
                {list.map((r) => (
                  <tr key={r.id} className="align-top hover:bg-zinc-50">
                    <td className="whitespace-nowrap px-3 py-2 text-zinc-600">{outreachDateLabel(r)}</td>
                    <td className="px-3 py-2">
                      <Link href={`/organizer/events/outreach/${r.id}`} className="font-medium text-zinc-900 hover:text-violet-700">
                        {r.programName}
                      </Link>
                      <p className="flex items-center gap-1 text-xs text-zinc-500">
                        {r.latitude != null
                          ? <MapPin className="h-3 w-3 shrink-0 text-emerald-600" aria-label="Has coordinates" />
                          : <MapPinOff className="h-3 w-3 shrink-0 text-zinc-300" aria-label="No coordinates" />}
                        {r.location ?? "—"}
                      </p>
                    </td>
                    <td className="px-3 py-2 text-xs text-zinc-600">
                      {r.outreachType ?? "—"}
                      {r.mode && <span className="ml-1 text-zinc-400">· {MODE_LABEL[r.mode]}</span>}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2 text-zinc-600">{r.state ?? "—"}</td>
                    <td className="px-3 py-2">
                      {r.status
                        ? <span className={cn("whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium", STATUS_CLS[r.status])}>{STATUS_LABEL[r.status]}</span>
                        : <span className="text-zinc-400">—</span>}
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums text-zinc-700">{r.participantCount?.toLocaleString("en-MY") ?? "—"}</td>
                    <td className="whitespace-nowrap px-3 py-2 text-right">
                      <Link href={`/organizer/events/outreach/${r.id}`} className="inline-flex rounded p-1.5 text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900" aria-label="Edit">
                        <Pencil className="h-4 w-4" />
                      </Link>
                      {canDelete && (
                        <button type="button" onClick={() => setDel(r)} className="inline-flex rounded p-1.5 text-zinc-400 hover:bg-rose-50 hover:text-rose-600" aria-label="Delete">
                          <Trash2 className="h-4 w-4" />
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
                {list.length === 0 && (
                  <tr><td colSpan={7} className="px-3 py-8 text-center text-sm text-zinc-500">No records match.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </>
      )}

      <ConfirmDialog
        open={!!del}
        onOpenChange={(o) => { if (!o) setDel(null); }}
        title="Delete outreach record?"
        description={del ? `“${del.programName}” will be deleted. This cannot be undone.` : ""}
        confirmLabel="Delete"
        destructive
        loading={busy}
        onConfirm={() => { if (del) return remove(del); }}
      />
    </div>
  );
}
