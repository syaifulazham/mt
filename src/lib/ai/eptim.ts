// The only place that calls the EPTIM consensus gateway. Logged like Gemini.
import { recordAiUsage, errorCode, ZERO_USAGE, type AiContext } from "./log";
import type { UsageCounts } from "./pricing";

const EPTIM_URL = () => process.env.EPTIM_URL ?? "https://eptim-core.bytesforge.net";

type EptimReply = {
  model?: string;
  tokens_used?: number;
  raw_response?: { usage?: { input_tokens?: number; output_tokens?: number; cache_read_input_tokens?: number } };
  model_responses?: Record<string, { tokens_used?: number }>;
};

// /consensus/single: the provider's own usage block (exact in/out tokens).
// /consensus: only `tokens_used` per model, logged as output tokens, unpriced.
function usageOf(data: EptimReply | null): UsageCounts {
  if (!data) return ZERO_USAGE;
  const u = data.raw_response?.usage;
  if (u) return { ...ZERO_USAGE, inputTokens: u.input_tokens ?? 0, outputTokens: u.output_tokens ?? 0, cachedTokens: u.cache_read_input_tokens ?? 0 };
  if (data.model_responses) {
    const out = Object.values(data.model_responses).reduce((a, r) => a + (r.tokens_used ?? 0), 0);
    return { ...ZERO_USAGE, outputTokens: out };
  }
  return { ...ZERO_USAGE, outputTokens: data.tokens_used ?? 0 };
}

/** POST to an EPTIM consensus endpoint; returns the response and its parsed JSON (null if not ok). */
export async function eptimPost(ctx: AiContext, endpoint: "consensus" | "consensus/single", body: { model?: string } & Record<string, unknown>) {
  const t0 = performance.now();
  const requested = `eptim:${body.model ?? "consensus"}`;
  try {
    const res = await fetch(`${EPTIM_URL()}/v1/${endpoint}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Api-Key": process.env.EPTIM_API_KEY ?? "" },
      body: JSON.stringify(body),
    });
    const data = res.ok ? await res.json() : null;
    const reply = data as EptimReply | null;
    await recordAiUsage(ctx, {
      provider: "EPTIM",
      // The model EPTIM actually used (e.g. claude-haiku-4-5-…) when it says.
      model: reply?.model ? `eptim:${reply.model}` : requested,
      usage: usageOf(reply), latencyMs: performance.now() - t0,
      success: res.ok, errorCode: res.ok ? null : `HTTP_${res.status}`,
    });
    return { res, data };
  } catch (e) {
    await recordAiUsage(ctx, { provider: "EPTIM", model: requested, usage: ZERO_USAGE, latencyMs: performance.now() - t0, success: false, errorCode: errorCode(e) });
    throw e;
  }
}
