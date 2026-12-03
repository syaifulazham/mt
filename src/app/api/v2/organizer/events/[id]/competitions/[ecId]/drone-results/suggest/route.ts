import { suggestHandler } from "@/lib/online-results-route";
import { droneSource } from "@/lib/online-sources";

// The judging template for Eptim Drone results: AI / default suggestion and creation.
// Shared with the other online platforms: see src/lib/online-results-route.ts.

export const maxDuration = 60;

export const POST = suggestHandler(droneSource);
