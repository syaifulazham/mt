// The only module allowed to import the Gemini SDK (see eslint.config.mjs).
// Every call made through it is logged to ai_usage_logs.
import {
  GoogleGenerativeAI,
  type ChatSession,
  type GenerateContentResult,
  type GenerativeModel,
  type ModelParams,
  type RequestOptions,
  type StartChatParams,
} from "@google/generative-ai";
import { recordAiUsage, errorCode, ZERO_USAGE, type AiContext } from "./log";
import type { UsageCounts } from "./pricing";

export { SchemaType } from "@google/generative-ai";
export type { Part, ResponseSchema, Content } from "@google/generative-ai";

export const DEFAULT_GEMINI_MODEL = "gemini-2.5-flash";

export function geminiApiKey(): string | undefined {
  return process.env.GEMINI_API_KEY ?? process.env.GOOGLE_AI_API_KEY ?? undefined;
}

export function geminiConfigured(): boolean {
  return !!geminiApiKey();
}

function usageOf(result: GenerateContentResult): UsageCounts {
  const r = result.response;
  const m = r.usageMetadata as (typeof r.usageMetadata & { thoughtsTokenCount?: number }) | undefined;
  if (!m) return ZERO_USAGE;
  const input = m.promptTokenCount ?? 0;
  const output = m.candidatesTokenCount ?? 0;
  const thinking = m.thoughtsTokenCount ?? Math.max(0, (m.totalTokenCount ?? 0) - input - output);
  const grounded = r.candidates?.some(c => (c.groundingMetadata?.webSearchQueries?.length ?? 0) > 0) ? 1 : 0;
  return { inputTokens: input, outputTokens: output, thinkingTokens: thinking, cachedTokens: m.cachedContentTokenCount ?? 0, searchQueries: grounded };
}

async function logged(ctx: AiContext, model: string, call: () => Promise<GenerateContentResult>) {
  const t0 = performance.now();
  try {
    const result = await call();
    await recordAiUsage(ctx, { provider: "GEMINI", model, usage: usageOf(result), latencyMs: performance.now() - t0, success: true });
    return result;
  } catch (e) {
    await recordAiUsage(ctx, { provider: "GEMINI", model, usage: ZERO_USAGE, latencyMs: performance.now() - t0, success: false, errorCode: errorCode(e) });
    throw e;
  }
}

export type LoggedChat = { sendMessage: ChatSession["sendMessage"] };
export type LoggedGeminiModel = {
  model: string;
  generateContent: GenerativeModel["generateContent"];
  startChat(params?: StartChatParams): LoggedChat;
};

/**
 * A Gemini model whose generateContent / chat sendMessage calls are logged.
 * `params.model` defaults to gemini-2.5-flash. Without a key, calls reject with AI_UNAVAILABLE.
 */
export function geminiModel(
  ctx: AiContext,
  params: Partial<ModelParams> = {},
  requestOptions?: RequestOptions,
): LoggedGeminiModel {
  const key = geminiApiKey();
  const name = params.model ?? DEFAULT_GEMINI_MODEL;
  // No key: calls reject (unlogged — nothing reached the provider) inside the
  // caller's own try/catch, as the SDK did when constructed with an empty key.
  const unavailable = () => Promise.reject(new Error("AI_UNAVAILABLE"));
  const m = key ? new GoogleGenerativeAI(key).getGenerativeModel({ ...params, model: name }, requestOptions) : null;
  return {
    model: name,
    generateContent: (req, opts) => m ? logged(ctx, name, () => m.generateContent(req, opts)) : unavailable(),
    startChat(chatParams) {
      const chat = m?.startChat(chatParams);
      return { sendMessage: (req, opts) => chat ? logged(ctx, name, () => chat.sendMessage(req, opts)) : unavailable() };
    },
  };
}
