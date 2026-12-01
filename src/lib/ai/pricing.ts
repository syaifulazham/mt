/**
 * Estimated USD price per 1M tokens, paid Standard tier
 * (https://ai.google.dev/gemini-api/docs/pricing, checked 2026-11-30).
 * Thinking tokens bill at the output rate. Free-tier and free daily grounding
 * allowances are ignored, so figures are an upper bound.
 */
type Price = { input: number; output: number; cached: number; perSearch: number };

const PRICES: Record<string, Price> = {
  "gemini-2.5-flash": { input: 0.30, output: 2.50, cached: 0.03, perSearch: 0.035 },
  // Behind EPTIM /consensus/single (model "claude"); Anthropic list price.
  "claude-haiku-4-5": { input: 1.00, output: 5.00, cached: 0.10, perSearch: 0 },
};

/** "eptim:claude-haiku-4-5-20251001" → the PRICES entry for "claude-haiku-4-5". */
function priceFor(model: string): Price | undefined {
  const m = model.replace(/^eptim:/, "");
  return PRICES[m] ?? PRICES[m.replace(/-\d{8}$/, "")];
}

export type UsageCounts = {
  inputTokens: number; outputTokens: number; thinkingTokens: number; cachedTokens: number; searchQueries: number;
};

export function estimateCostUsd(model: string, u: UsageCounts): number {
  const p = priceFor(model);
  if (!p) return 0; // unknown / multi-model (EPTIM consensus) — tokens still logged
  const uncached = Math.max(0, u.inputTokens - u.cachedTokens);
  return (uncached * p.input + u.cachedTokens * p.cached + (u.outputTokens + u.thinkingTokens) * p.output) / 1_000_000
    + u.searchQueries * p.perSearch;
}
