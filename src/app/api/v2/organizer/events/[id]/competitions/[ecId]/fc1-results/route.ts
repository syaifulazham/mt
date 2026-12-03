import { resultsHandlers } from "@/lib/online-results-route";
import { fc1Source } from "@/lib/online-sources";

// Eptim FC-1 results → judging scores of one event-competition. Shared with the other
// online platforms: see src/lib/online-results-route.ts for the actions.

export const dynamic = "force-dynamic";
export const maxDuration = 120;

const handlers = resultsHandlers(fc1Source);
export const GET = handlers.GET;
export const POST = handlers.POST;
