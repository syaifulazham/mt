import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getOrganizerSession } from "@/lib/auth/session";
import { OrganizerShell } from "@/components/organizer/OrganizerShell";
import { AiUsageClient } from "@/components/organizer/AiUsageClient";
import { aiUsageStats } from "@/lib/ai/stats";
import { AI_FEATURES } from "@/lib/ai/features";
import { db } from "@/lib/db";

export const metadata: Metadata = { title: "AI Usage" };
export const dynamic = "force-dynamic";

const AI_USAGE_ROLES = ["SUPER_ADMIN", "ADMIN"];

type SP = Promise<{ from?: string; to?: string; event?: string; feature?: string; by?: string }>;

const DAY = 86_400_000;
const isDate = (s?: string) => !!s && /^\d{4}-\d{2}-\d{2}$/.test(s);
// Dates in the filter are Malaysian calendar days (UTC+8).
const myDayStart = (s: string) => new Date(`${s}T00:00:00+08:00`);
const myToday = () => new Date(Date.now() + 8 * 3_600_000).toISOString().slice(0, 10);

export default async function AiUsagePage({ searchParams }: { searchParams: SP }) {
  const session = await getOrganizerSession();
  if (!session) redirect("/organizer/login");
  if (!AI_USAGE_ROLES.includes(session.role)) redirect("/organizer/dashboard");

  const sp = await searchParams;
  const to = isDate(sp.to) ? sp.to! : myToday();
  const from = isDate(sp.from) ? sp.from! : new Date(myDayStart(to).getTime() - 29 * DAY + 8 * 3_600_000).toISOString().slice(0, 10);
  const granularity = sp.by === "month" ? "month" : "day";
  const feature = sp.feature && sp.feature in AI_FEATURES ? sp.feature : null;
  const eventId = sp.event || null;

  const [stats, events] = await Promise.all([
    aiUsageStats({ from: myDayStart(from), to: new Date(myDayStart(to).getTime() + DAY), eventId, feature, granularity }),
    db.event.findMany({ select: { id: true, name: true }, orderBy: { createdAt: "desc" }, take: 200 }),
  ]);

  return (
    <OrganizerShell userName={session.name} role={session.role}>
      <div className="p-6 max-w-6xl mx-auto space-y-5">
        <div>
          <h1 className="text-xl font-bold text-zinc-900">AI Usage</h1>
          <p className="text-sm text-zinc-500">
            Calls, tokens and estimated cost of every AI helper (Gemini and EPTIM). Costs are estimates at list price and
            ignore free-tier allowances.
          </p>
        </div>
        <AiUsageClient
          stats={stats}
          filter={{ from, to, eventId: eventId ?? "", feature: feature ?? "", granularity }}
          events={events}
          features={Object.entries(AI_FEATURES).map(([key, v]) => ({ key, label: v.label }))}
        />
      </div>
    </OrganizerShell>
  );
}
