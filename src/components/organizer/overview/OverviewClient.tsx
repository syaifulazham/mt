"use client";

import { useMemo, useState } from "react";
import dynamic from "next/dynamic";
import { Loader2, MapPinOff, Search } from "lucide-react";
import { cn } from "@/lib/utils";
import { KIND_STYLE, itemKey, type OverviewItem, type OverviewKind, type Selection } from "./shared";


const OverviewMap = dynamic(() => import("./OverviewMap"), {
  ssr: false,
  loading: () => (
    <div className="flex h-full items-center justify-center text-sm text-zinc-400">
      <Loader2 className="mr-2 h-5 w-5 animate-spin" />Loading map…
    </div>
  ),
});

const norm = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "");

export function OverviewClient({ items }: { items: OverviewItem[] }) {
  const [q, setQ] = useState("");
  const [kinds, setKinds] = useState<Record<OverviewKind, boolean>>({ event: true, outreach: true });
  const [showArchived, setShowArchived] = useState(false);
  const [selected, setSelected] = useState<Selection>(null);

  const visible = useMemo(
    () => items.filter((i) => kinds[i.kind] && (showArchived || !i.archived)),
    [items, kinds, showArchived],
  );
  const list = useMemo(() => {
    const terms = norm(q).split(/\s+/).filter(Boolean);
    const hit = (i: OverviewItem) => {
      if (!terms.length) return true;
      const hay = norm([i.name, i.place, i.state, i.date, ...i.tags].filter(Boolean).join(" "));
      return terms.every((t) => hay.includes(t));
    };
    return visible.filter(hit).sort((a, b) =>
      (a.lat == null ? 1 : 0) - (b.lat == null ? 1 : 0) || (b.sortDate ?? "").localeCompare(a.sortDate ?? ""));
  }, [visible, q]);
  const counts = useMemo(() => ({
    event: visible.filter((i) => i.kind === "event" && i.lat != null).length,
    outreach: visible.filter((i) => i.kind === "outreach" && i.lat != null).length,
    missing: visible.filter((i) => i.lat == null).length,
  }), [visible]);

  return (
    <div className="flex h-full min-h-0">
      <aside className="flex w-80 shrink-0 flex-col border-r bg-white">
        <div className="space-y-2 border-b p-3">
          <h1 className="text-base font-semibold text-zinc-900">Overview</h1>
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400" />
            <input
              value={q} onChange={(e) => setQ(e.target.value)} placeholder="Cari…" aria-label="Cari event atau outreach"
              className="w-full rounded-md border border-zinc-200 py-1.5 pl-8 pr-2 text-sm focus:outline-none focus:ring-2 focus:ring-violet-400"
            />
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {(Object.keys(KIND_STYLE) as OverviewKind[]).map((k) => {
              const { label, Icon, text, bg } = KIND_STYLE[k];
              return (
                <button
                  key={k} type="button" aria-pressed={kinds[k]}
                  onClick={() => setKinds((p) => ({ ...p, [k]: !p[k] }))}
                  className={cn("inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs",
                    kinds[k] ? cn(bg, text, "border-transparent") : "border-zinc-200 text-zinc-400 line-through")}
                >
                  <Icon className="h-3 w-3" />{label} · {counts[k]}
                </button>
              );
            })}
            <label className="ml-auto flex items-center gap-1 text-[11px] text-zinc-500">
              <input type="checkbox" checked={showArchived} onChange={(e) => setShowArchived(e.target.checked)} />Tunjuk arkib
            </label>
          </div>
          {counts.missing > 0 && (
            <p className="text-[11px] text-zinc-400">{counts.missing} without a location are listed at the end, not on the map.</p>
          )}
        </div>
        <ul className="flex-1 divide-y overflow-y-auto">
          {list.map((i) => {
            const k = itemKey(i);
            const { Icon, text, bg } = KIND_STYLE[i.kind];
            const placed = i.lat != null && i.lng != null;
            const active = selected?.key === k;
            return (
              <li key={k}>
                <button
                  type="button" disabled={!placed}
                  onClick={() => setSelected((s) => ({ key: k, nonce: (s?.nonce ?? 0) + 1 }))}
                  className={cn("flex w-full items-start gap-2.5 px-3 py-2 text-left",
                    active ? "bg-violet-50" : placed ? "hover:bg-zinc-50" : "cursor-default opacity-60")}
                  title={placed ? "Show on map" : "No location"}
                >
                  <span className={cn("mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full", bg, text)}>
                    <Icon className="h-3.5 w-3.5" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm text-zinc-900">{i.name}</span>
                    <span className="block truncate text-[11px] text-zinc-500">
                      {[i.date, i.state].filter(Boolean).join(" · ") || "—"}
                    </span>
                  </span>
                  {!placed && <MapPinOff className="mt-1 h-3.5 w-3.5 shrink-0 text-zinc-300" aria-label="No location" />}
                </button>
              </li>
            );
          })}
          {list.length === 0 && <li className="p-6 text-center text-sm text-zinc-400">Tiada padanan.</li>}
        </ul>
      </aside>
      <div className="relative min-w-0 flex-1">
        <OverviewMap items={visible} selected={selected} />
      </div>
    </div>
  );
}
