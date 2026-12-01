"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { AiStats } from "@/lib/ai/stats";

type Filter = { from: string; to: string; eventId: string; feature: string; granularity: "day" | "month" };
type Metric = "calls" | "costUsd" | "tokens";

const usd = (n: number) => (n === 0 ? "$0" : n < 0.01 ? `$${n.toFixed(4)}` : `$${n.toFixed(2)}`);
const int = (n: number) => n.toLocaleString("en-MY");
const compact = (n: number) => Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 }).format(n);
const pct = (a: number, b: number) => (b ? `${((a / b) * 100).toFixed(1)}%` : "—");

const ACTOR_LABEL: Record<string, string> = {
  ORGANIZER: "Organizer", MANAGER: "Manager", PARTICIPANT: "Participant", PUBLIC: "Public visitor", SYSTEM: "System",
};

export function AiUsageClient({ stats, filter, events, features }: {
  stats: AiStats;
  filter: Filter;
  events: { id: string; name: string }[];
  features: { key: string; label: string }[];
}) {
  const router = useRouter();
  const [f, setF] = useState(filter);
  const [metric, setMetric] = useState<Metric>("calls");

  function apply(next: Filter) {
    setF(next);
    const q = new URLSearchParams({ from: next.from, to: next.to, by: next.granularity });
    if (next.eventId) q.set("event", next.eventId);
    if (next.feature) q.set("feature", next.feature);
    router.push(`/organizer/ai-usage?${q}`);
  }

  const t = stats.totals;
  const tokens = t.inputTokens + t.outputTokens + t.thinkingTokens;

  return (
    <div className="space-y-5">
      {/* Filters */}
      <form
        className="flex flex-wrap items-end gap-3 rounded-lg border border-zinc-200 bg-white p-3"
        onSubmit={(e) => { e.preventDefault(); apply(f); }}
      >
        <Field label="From"><input type="date" value={f.from} max={f.to} onChange={(e) => setF({ ...f, from: e.target.value })} className={INPUT} /></Field>
        <Field label="To"><input type="date" value={f.to} min={f.from} onChange={(e) => setF({ ...f, to: e.target.value })} className={INPUT} /></Field>
        <Field label="Event">
          <select value={f.eventId} onChange={(e) => apply({ ...f, eventId: e.target.value })} className={`${INPUT} max-w-[16rem]`}>
            <option value="">All (incl. non-event)</option>
            {events.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
          </select>
        </Field>
        <Field label="Feature">
          <select value={f.feature} onChange={(e) => apply({ ...f, feature: e.target.value })} className={`${INPUT} max-w-[16rem]`}>
            <option value="">All features</option>
            {features.map((x) => <option key={x.key} value={x.key}>{x.label}</option>)}
          </select>
        </Field>
        <Field label="Group by">
          <select value={f.granularity} onChange={(e) => apply({ ...f, granularity: e.target.value as Filter["granularity"] })} className={INPUT}>
            <option value="day">Day</option>
            <option value="month">Month</option>
          </select>
        </Field>
        <button type="submit" className="h-9 rounded-md bg-zinc-900 px-4 text-sm font-medium text-white hover:bg-zinc-800">Apply</button>
      </form>

      {/* KPIs */}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        <Kpi label="AI calls" value={int(t.calls)} />
        <Kpi label="Estimated cost" value={usd(t.costUsd)} />
        <Kpi label="Tokens" value={compact(tokens)} sub={`${compact(t.inputTokens)} in · ${compact(t.outputTokens + t.thinkingTokens)} out`} />
        <Kpi label="Error rate" value={pct(t.errors, t.calls)} sub={`${int(t.errors)} failed`} />
        <Kpi label="Avg latency" value={t.calls ? `${(t.avgLatencyMs / 1000).toFixed(1)} s` : "—"} sub={`${int(t.users)} signed-in user${t.users === 1 ? "" : "s"}`} />
      </div>

      {t.calls === 0 ? (
        <div className="rounded-lg border border-dashed border-zinc-300 bg-white p-10 text-center text-sm text-zinc-500">
          No AI calls in this period.
        </div>
      ) : (
        <>
          {/* Trend */}
          <Card title={`Trend by ${f.granularity}`} right={
            <div className="flex rounded-md border border-zinc-200 p-0.5 text-xs">
              {([["calls", "Calls"], ["costUsd", "Cost"], ["tokens", "Tokens"]] as const).map(([k, l]) => (
                <button key={k} type="button" onClick={() => setMetric(k)}
                  className={`rounded px-2.5 py-1 ${metric === k ? "bg-zinc-900 text-white" : "text-zinc-600 hover:bg-zinc-100"}`}>{l}</button>
              ))}
            </div>
          }>
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={stats.trend} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#f4f4f5" vertical={false} />
                  <XAxis dataKey="bucket" tick={{ fontSize: 11, fill: "#71717a" }} tickLine={false} axisLine={false}
                    tickFormatter={(b: string) => (b.length === 10 ? b.slice(5) : b)} />
                  <YAxis tick={{ fontSize: 11, fill: "#71717a" }} tickLine={false} axisLine={false} width={48}
                    tickFormatter={(v: number) => (metric === "costUsd" ? usd(v) : compact(v))} />
                  <Tooltip cursor={{ fill: "#f4f4f5" }}
                    formatter={(v) => [metric === "costUsd" ? usd(Number(v)) : int(Number(v)), metric === "costUsd" ? "Cost" : metric === "tokens" ? "Tokens" : "Calls"]} />
                  <Bar dataKey={metric} fill="#0ea5e9" radius={[3, 3, 0, 0]} maxBarSize={36} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </Card>

          <Card title="By feature">
            <Table head={["Feature", "Calls", "Errors", "Tokens in", "Tokens out", "Avg latency", "Est. cost"]}>
              {stats.byFeature.map((r) => (
                <tr key={r.feature} className="border-t border-zinc-100">
                  <td className={TD}>
                    <button type="button" className="text-left text-zinc-900 hover:underline" onClick={() => apply({ ...f, feature: r.feature })}>{r.label}</button>
                  </td>
                  <Num>{int(r.calls)}</Num>
                  <Num className={r.errors ? "text-red-600" : ""}>{int(r.errors)}</Num>
                  <Num>{compact(r.inputTokens)}</Num>
                  <Num>{compact(r.outputTokens + r.thinkingTokens)}</Num>
                  <Num>{(r.avgLatencyMs / 1000).toFixed(1)} s</Num>
                  <Num className="font-medium">{usd(r.costUsd)}</Num>
                </tr>
              ))}
            </Table>
          </Card>

          <div className="grid gap-5 xl:grid-cols-2">
            <Card title="By event">
              <Table head={["Event", "Calls", "Est. cost"]}>
                {stats.byEvent.map((r) => (
                  <tr key={r.eventId ?? "none"} className="border-t border-zinc-100">
                    <td className={TD}>
                      {r.eventId ? (
                        <button type="button" className="text-left text-zinc-900 hover:underline" onClick={() => apply({ ...f, eventId: r.eventId! })}>{r.eventName}</button>
                      ) : <span className="text-zinc-500">{r.eventName}</span>}
                    </td>
                    <Num>{int(r.calls)}</Num>
                    <Num className="font-medium">{usd(r.costUsd)}</Num>
                  </tr>
                ))}
              </Table>
            </Card>

            <Card title="By model">
              <Table head={["Provider", "Model", "Calls", "Errors", "Est. cost"]} left={2}>
                {stats.byModel.map((r) => (
                  <tr key={`${r.provider}|${r.model}`} className="border-t border-zinc-100">
                    <td className={TD}>{r.provider}</td>
                    <td className={`${TD} whitespace-nowrap font-mono text-xs`}>{r.model}</td>
                    <Num>{int(r.calls)}</Num>
                    <Num className={r.errors ? "text-red-600" : ""}>{int(r.errors)}</Num>
                    <Num className="font-medium">{r.costUsd === 0 && r.provider === "EPTIM" ? "n/a" : usd(r.costUsd)}</Num>
                  </tr>
                ))}
              </Table>
            </Card>
          </div>

          <Card title="Top users (by estimated cost)">
            <Table head={["User", "Type", "Calls", "Errors", "Tokens", "Est. cost"]} left={2}>
              {stats.byUser.map((r) => (
                <tr key={`${r.actorType}|${r.actorId}|${r.actorName}`} className="border-t border-zinc-100">
                  <td className={TD}>{r.actorName || (r.actorType === "PUBLIC" ? "Anonymous visitors" : r.actorId ?? "—")}</td>
                  <td className={`${TD} text-zinc-500`}>{ACTOR_LABEL[r.actorType] ?? r.actorType}</td>
                  <Num>{int(r.calls)}</Num>
                  <Num className={r.errors ? "text-red-600" : ""}>{int(r.errors)}</Num>
                  <Num>{compact(r.inputTokens + r.outputTokens + r.thinkingTokens)}</Num>
                  <Num className="font-medium">{usd(r.costUsd)}</Num>
                </tr>
              ))}
            </Table>
          </Card>

          {stats.recentErrors.length > 0 && (
            <Card title="Recent failures">
              <Table head={["When", "Feature", "User", "Error"]} left={4}>
                {stats.recentErrors.map((r, i) => (
                  <tr key={i} className="border-t border-zinc-100">
                    <td className={`${TD} whitespace-nowrap text-zinc-500`}>
                      {new Date(r.createdAt).toLocaleString("en-MY", { timeZone: "Asia/Kuala_Lumpur", dateStyle: "medium", timeStyle: "short" })}
                    </td>
                    <td className={TD}>{r.label}</td>
                    <td className={TD}>{r.actorName || ACTOR_LABEL[r.actorType] || r.actorType}</td>
                    <td className={`${TD} font-mono text-xs text-red-600`}>{r.errorCode ?? "—"}</td>
                  </tr>
                ))}
              </Table>
            </Card>
          )}
        </>
      )}
    </div>
  );
}

const INPUT = "h-9 rounded-md border border-zinc-300 bg-white px-2 text-sm text-zinc-900";
const TD = "px-3 py-2 text-sm";

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="flex flex-col gap-1 text-xs font-medium text-zinc-600">
      {label}
      {children}
    </label>
  );
}

function Kpi({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="rounded-lg border border-zinc-200 bg-white p-4">
      <div className="text-xs font-medium text-zinc-500">{label}</div>
      <div className="mt-1 text-2xl font-semibold tabular-nums text-zinc-900">{value}</div>
      {sub && <div className="mt-0.5 text-xs text-zinc-500">{sub}</div>}
    </div>
  );
}

function Card({ title, right, children }: { title: string; right?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="rounded-lg border border-zinc-200 bg-white">
      <div className="flex items-center justify-between border-b border-zinc-100 px-4 py-3">
        <h2 className="text-sm font-semibold text-zinc-900">{title}</h2>
        {right}
      </div>
      <div className="p-2">{children}</div>
    </section>
  );
}

/** `left` = how many leading columns are text (left-aligned); the rest are numbers. */
function Table({ head, left = 1, children }: { head: string[]; left?: number; children: React.ReactNode }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full">
        <thead>
          <tr>
            {head.map((h, i) => (
              <th key={h} className={`px-3 py-2 text-xs font-medium text-zinc-500 ${i < left ? "text-left" : "text-right"}`}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}

function Num({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return <td className={`px-3 py-2 text-right text-sm tabular-nums text-zinc-700 ${className}`}>{children}</td>;
}
