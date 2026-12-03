"use client";

import { OnlineJudgingPanel, type OnlinePanelSource } from "@/components/organizer/events/OnlineJudgingPanel";
import { CSI_LABELS } from "@/lib/csi-score-template";

// Eptim CSI page → per competition: the shared online-results judging panel
// (template + "Selaraskan keputusan"), on the CSI results route.

const CSI_PANEL: OnlinePanelSource = { resultsPath: "csi-results", name: "Eptim CSI", labels: CSI_LABELS };

export function CsiJudgingPanel({ eventId, ecId }: { eventId: string; ecId: string }) {
  return <OnlineJudgingPanel eventId={eventId} ecId={ecId} source={CSI_PANEL} />;
}
