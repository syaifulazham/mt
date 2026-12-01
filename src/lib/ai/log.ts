import { db } from "@/lib/db";
import type { AiFeature } from "./features";
import { estimateCostUsd, type UsageCounts } from "./pricing";

export type AiActor =
  | { type: "ORGANIZER" | "MANAGER" | "PARTICIPANT"; id: string; name?: string | null }
  | { type: "PUBLIC" | "SYSTEM"; id?: null; name?: string | null };

/** Who and what an AI call is for. Required by every helper in src/lib/ai. */
export type AiContext = {
  feature: AiFeature;
  actor: AiActor;
  eventId?: string | null;
  eventCompetitionId?: string | null;
};

export const ZERO_USAGE: UsageCounts = { inputTokens: 0, outputTokens: 0, thinkingTokens: 0, cachedTokens: 0, searchQueries: 0 };

export function errorCode(e: unknown): string {
  const status = (e as { status?: number })?.status;
  if (status) return `HTTP_${status}`;
  const msg = e instanceof Error ? e.message : String(e);
  const m = msg.match(/\[(\d{3})[^\]]*\]/);
  if (m) return `HTTP_${m[1]}`;
  return (e instanceof Error ? e.name : "ERROR").slice(0, 60);
}

/** Write one usage row. Never throws: logging must not break the feature. */
export async function recordAiUsage(ctx: AiContext, row: {
  provider: "GEMINI" | "EPTIM"; model: string; usage: UsageCounts; latencyMs: number; success: boolean; errorCode?: string | null;
}) {
  try {
    await db.aiUsageLog.create({
      data: {
        feature: ctx.feature,
        provider: row.provider,
        model: row.model,
        actorType: ctx.actor.type,
        actorId: ctx.actor.id ?? null,
        actorName: ctx.actor.name?.slice(0, 200) ?? null,
        eventId: ctx.eventId ?? null,
        eventCompetitionId: ctx.eventCompetitionId ?? null,
        ...row.usage,
        costUsd: estimateCostUsd(row.model, row.usage),
        latencyMs: Math.round(row.latencyMs),
        success: row.success,
        errorCode: row.errorCode ?? null,
      },
    });
  } catch (e) {
    console.error("[ai-usage] failed to record", e);
  }
}

/** Actor for a signed-in organizer (the shape getOrganizerSession returns). */
export function organizerActor(s: { id: string; name?: string | null; email?: string | null }): AiActor {
  return { type: "ORGANIZER", id: s.id, name: s.name || s.email || null };
}
