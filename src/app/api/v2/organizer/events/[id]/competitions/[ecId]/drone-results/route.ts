import { resultsHandlers } from "@/lib/online-results-route";
import { droneSource } from "@/lib/online-sources";

// Eptim Drone results → judging scores of one event-competition. Shared with the other
// online platforms: see src/lib/online-results-route.ts for the actions.

export const dynamic = "force-dynamic";
export const maxDuration = 120;

const handlers = resultsHandlers(droneSource);
export const GET = handlers.GET;
export const POST = handlers.POST;
