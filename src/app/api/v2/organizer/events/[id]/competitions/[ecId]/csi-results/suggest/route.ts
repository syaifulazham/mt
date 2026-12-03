import { suggestHandler } from "@/lib/online-results-route";
import { csiSource } from "@/lib/online-sources";

// The judging template for Eptim CSI results: AI / default suggestion and creation.
// Shared with the other online platforms: see src/lib/online-results-route.ts.

export const maxDuration = 60;

export const POST = suggestHandler(csiSource);
