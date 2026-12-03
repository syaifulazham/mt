import { suggestHandler } from "@/lib/online-results-route";
import { fc1Source } from "@/lib/online-sources";

// The judging template for Eptim FC-1 results: AI / default suggestion and creation.
// Shared with the other online platforms: see src/lib/online-results-route.ts.

export const maxDuration = 60;

export const POST = suggestHandler(fc1Source);
