"use client";

import { cn } from "@/lib/utils";
import type { SurveyStatus } from "@/lib/survey/shared";

export const inputCls =
  "w-full rounded-md border border-zinc-200 bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-violet-400 disabled:bg-zinc-50 disabled:text-zinc-400";
export const btnPrimary =
  "inline-flex items-center justify-center gap-2 rounded-md bg-violet-600 px-4 py-2 text-sm font-medium text-white hover:bg-violet-700 disabled:opacity-50";
export const btnGhost =
  "inline-flex items-center justify-center gap-2 rounded-md border border-zinc-200 bg-white px-4 py-2 text-sm text-zinc-700 hover:bg-zinc-50 disabled:opacity-50";

const STATUS: Record<SurveyStatus, [string, string]> = {
  DRAFT:     ["Draft", "bg-zinc-100 text-zinc-600"],
  PUBLISHED: ["Published", "bg-emerald-100 text-emerald-700"],
  CLOSED:    ["Closed", "bg-amber-100 text-amber-700"],
};
export const StatusBadge = ({ status }: { status: SurveyStatus }) => (
  <span className={cn("rounded-full px-2 py-0.5 text-xs font-medium", STATUS[status][1])}>{STATUS[status][0]}</span>
);

export const fmt = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString("en-MY", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kuala_Lumpur" }) : "—";

/** fetch + JSON, throwing the API's message on failure. */
export async function api<T>(url: string, method = "GET", body?: unknown): Promise<T> {
  const res = await fetch(url, {
    method, ...(body === undefined ? {} : { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
  });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(j.error ?? "Request failed.");
  return j as T;
}
export const errText = (e: unknown) => (e instanceof Error ? e.message : "Request failed.");

/** A list of checkboxes; nothing ticked means "everyone". */
export function PickList({ label, allLabel, items, value, onChange }: {
  label: string; allLabel: string; items: { id: string; name: string }[]; value: string[]; onChange: (v: string[]) => void;
}) {
  return (
    <details className="rounded-md border border-zinc-200 bg-white">
      <summary className="cursor-pointer px-3 py-2 text-sm text-zinc-700">
        {label}: <b>{value.length ? `${value.length} selected` : allLabel}</b>
      </summary>
      <div className="max-h-52 space-y-1 overflow-y-auto border-t px-3 py-2">
        {value.length > 0 && <button type="button" onClick={() => onChange([])} className="text-xs text-violet-600 hover:underline">Clear</button>}
        {items.map((i) => (
          <label key={i.id} className="flex items-center gap-2 text-sm text-zinc-700">
            <input type="checkbox" className="accent-violet-600" checked={value.includes(i.id)}
              onChange={(e) => onChange(e.target.checked ? [...value, i.id] : value.filter((x) => x !== i.id))} />
            {i.name}
          </label>
        ))}
      </div>
    </details>
  );
}
