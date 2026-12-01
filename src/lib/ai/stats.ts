import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { aiFeatureLabel } from "./features";

/** Aggregates for the organizer AI Usage page (/organizer/ai-usage). */

export type AiStatsFilter = {
  from: Date; // inclusive
  to: Date; // exclusive
  eventId?: string | null;
  feature?: string | null;
  granularity: "day" | "month";
};

const TZ = "Asia/Kuala_Lumpur";

type Sums = { calls: number; errors: number; inputTokens: number; outputTokens: number; thinkingTokens: number; costUsd: number };

export type AiStats = {
  totals: Sums & { avgLatencyMs: number; users: number };
  trend: { bucket: string; calls: number; errors: number; tokens: number; costUsd: number }[];
  byFeature: (Sums & { feature: string; label: string; avgLatencyMs: number })[];
  byUser: (Sums & { actorType: string; actorId: string | null; actorName: string | null })[];
  byEvent: (Sums & { eventId: string | null; eventName: string })[];
  byModel: (Sums & { provider: string; model: string })[];
  recentErrors: { createdAt: string; feature: string; label: string; actorName: string | null; actorType: string; errorCode: string | null; model: string }[];
};

function where(f: AiStatsFilter): Prisma.AiUsageLogWhereInput {
  return {
    createdAt: { gte: f.from, lt: f.to },
    ...(f.eventId ? { eventId: f.eventId } : {}),
    ...(f.feature ? { feature: f.feature } : {}),
  };
}

const SUM = { inputTokens: true, outputTokens: true, thinkingTokens: true, costUsd: true } as const;

function sums(
  g: { _count: { _all: number }; _sum: { inputTokens: number | null; outputTokens: number | null; thinkingTokens: number | null; costUsd: number | null } },
  errors: number,
): Sums {
  return {
    calls: g._count._all,
    errors,
    inputTokens: g._sum.inputTokens ?? 0,
    outputTokens: g._sum.outputTokens ?? 0,
    thinkingTokens: g._sum.thinkingTokens ?? 0,
    costUsd: g._sum.costUsd ?? 0,
  };
}

/** Every day / month in the range (Malaysian calendar), zero where nothing was logged. */
function fillBuckets(f: AiStatsFilter, rows: Map<string, Omit<AiStats["trend"][number], "bucket">>): AiStats["trend"] {
  const zero = { calls: 0, errors: 0, tokens: 0, costUsd: 0 };
  const local = (d: Date) => new Date(d.getTime() + 8 * 3_600_000).toISOString(); // UTC+8, no DST
  const keys: string[] = [];
  if (f.granularity === "month") {
    const [y0, m0] = local(f.from).slice(0, 7).split("-").map(Number);
    const end = local(new Date(f.to.getTime() - 1)).slice(0, 7);
    for (let y = y0, m = m0; keys.length < 240; m === 12 ? (y++, m = 1) : m++) {
      const k = `${y}-${String(m).padStart(2, "0")}`;
      keys.push(k);
      if (k >= end) break;
    }
  } else {
    for (let t = f.from.getTime(); t < f.to.getTime() && keys.length < 1100; t += 86_400_000) keys.push(local(new Date(t)).slice(0, 10));
  }
  for (const k of rows.keys()) if (!keys.includes(k)) keys.push(k);
  return keys.sort().map(bucket => ({ bucket, ...(rows.get(bucket) ?? zero) }));
}

export async function aiUsageStats(f: AiStatsFilter): Promise<AiStats> {
  const w = where(f);
  const wErr: Prisma.AiUsageLogWhereInput = { ...w, success: false };

  const conds = [Prisma.sql`"createdAt" >= ${f.from}`, Prisma.sql`"createdAt" < ${f.to}`];
  if (f.eventId) conds.push(Prisma.sql`"eventId" = ${f.eventId}`);
  if (f.feature) conds.push(Prisma.sql`"feature" = ${f.feature}`);
  const unit = f.granularity === "month" ? "month" : "day";

  const [total, errTotal, users, trendRows, feat, featErr, user, userErr, ev, evErr, mdl, mdlErr, recent] = await Promise.all([
    db.aiUsageLog.aggregate({ where: w, _count: { _all: true }, _sum: SUM, _avg: { latencyMs: true } }),
    db.aiUsageLog.count({ where: wErr }),
    db.aiUsageLog.groupBy({ by: ["actorType", "actorId"], where: { ...w, actorId: { not: null } } }),
    db.$queryRaw<{ bucket: Date; calls: bigint; errors: bigint; tokens: bigint; cost: number }[]>(Prisma.sql`
      SELECT date_trunc(${unit}, "createdAt" AT TIME ZONE 'UTC' AT TIME ZONE ${TZ}) AS bucket,
             count(*) AS calls,
             count(*) FILTER (WHERE NOT "success") AS errors,
             coalesce(sum("inputTokens" + "outputTokens" + "thinkingTokens"), 0) AS tokens,
             coalesce(sum("costUsd"), 0)::float8 AS cost
      FROM "ai_usage_logs"
      WHERE ${Prisma.join(conds, " AND ")}
      GROUP BY 1 ORDER BY 1`),
    db.aiUsageLog.groupBy({ by: ["feature"], where: w, _count: { _all: true }, _sum: SUM, _avg: { latencyMs: true } }),
    db.aiUsageLog.groupBy({ by: ["feature"], where: wErr, _count: { _all: true } }),
    db.aiUsageLog.groupBy({ by: ["actorType", "actorId", "actorName"], where: w, _count: { _all: true }, _sum: SUM }),
    db.aiUsageLog.groupBy({ by: ["actorType", "actorId", "actorName"], where: wErr, _count: { _all: true } }),
    db.aiUsageLog.groupBy({ by: ["eventId"], where: w, _count: { _all: true }, _sum: SUM }),
    db.aiUsageLog.groupBy({ by: ["eventId"], where: wErr, _count: { _all: true } }),
    db.aiUsageLog.groupBy({ by: ["provider", "model"], where: w, _count: { _all: true }, _sum: SUM }),
    db.aiUsageLog.groupBy({ by: ["provider", "model"], where: wErr, _count: { _all: true } }),
    db.aiUsageLog.findMany({
      where: wErr, orderBy: { createdAt: "desc" }, take: 15,
      select: { createdAt: true, feature: true, actorName: true, actorType: true, errorCode: true, model: true },
    }),
  ]);

  const errMap = <T,>(rows: (T & { _count: { _all: number } })[], key: (r: T) => string) =>
    new Map(rows.map(r => [key(r), r._count._all]));
  const featErrs = errMap(featErr, r => r.feature);
  const userKey = (r: { actorType: string; actorId: string | null; actorName: string | null }) => `${r.actorType}|${r.actorId}|${r.actorName}`;
  const userErrs = errMap(userErr, userKey);
  const evErrs = errMap(evErr, r => r.eventId ?? "");
  const mdlErrs = errMap(mdlErr, r => `${r.provider}|${r.model}`);

  // Event ids are opaque (no FK); names resolve while the event still exists.
  const evIds = ev.map(e => e.eventId).filter((x): x is string => !!x);
  const evNames = new Map(
    (evIds.length ? await db.event.findMany({ where: { id: { in: evIds } }, select: { id: true, name: true } }) : [])
      .map(e => [e.id, e.name]),
  );

  const byCost = <T extends Sums>(a: T, b: T) => b.costUsd - a.costUsd || b.calls - a.calls;

  return {
    totals: {
      ...sums(total, errTotal),
      avgLatencyMs: Math.round(total._avg.latencyMs ?? 0),
      users: users.length,
    },
    trend: fillBuckets(f, new Map(trendRows.map(r => [
      r.bucket.toISOString().slice(0, unit === "month" ? 7 : 10),
      { calls: Number(r.calls), errors: Number(r.errors), tokens: Number(r.tokens), costUsd: Number(r.cost) },
    ]))),
    byFeature: feat.map(g => ({
      feature: g.feature, label: aiFeatureLabel(g.feature),
      avgLatencyMs: Math.round(g._avg.latencyMs ?? 0),
      ...sums(g, featErrs.get(g.feature) ?? 0),
    })).sort(byCost),
    byUser: user.map(g => ({
      actorType: g.actorType, actorId: g.actorId, actorName: g.actorName,
      ...sums(g, userErrs.get(userKey(g)) ?? 0),
    })).sort(byCost).slice(0, 25),
    byEvent: ev.map(g => ({
      eventId: g.eventId,
      eventName: g.eventId ? evNames.get(g.eventId) ?? `(deleted event ${g.eventId.slice(0, 8)})` : "Not event-specific",
      ...sums(g, evErrs.get(g.eventId ?? "") ?? 0),
    })).sort(byCost),
    byModel: mdl.map(g => ({ provider: g.provider, model: g.model, ...sums(g, mdlErrs.get(`${g.provider}|${g.model}`) ?? 0) })).sort(byCost),
    recentErrors: recent.map(r => ({
      createdAt: r.createdAt.toISOString(), feature: r.feature, label: aiFeatureLabel(r.feature),
      actorName: r.actorName, actorType: r.actorType, errorCode: r.errorCode, model: r.model,
    })),
  };
}
