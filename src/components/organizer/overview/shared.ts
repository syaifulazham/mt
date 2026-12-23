import { CalendarDays, Handshake } from "lucide-react";

export type OverviewKind = "event" | "outreach";
export type OverviewItem = {
  kind: OverviewKind;
  id: string;
  name: string;
  href: string;
  lat: number | null;
  lng: number | null;
  date: string | null;
  sortDate: string | null;
  place: string | null;
  state: string | null;
  tags: string[];
  /** Archived event or cancelled outreach: hidden unless "Tunjuk arkib" is ticked. */
  archived: boolean;
  details: [string, string][];
};
export type Selection = { key: string; nonce: number } | null;

export const itemKey = (i: Pick<OverviewItem, "kind" | "id">) => `${i.kind}:${i.id}`;

export const KIND_STYLE: Record<OverviewKind, { label: string; Icon: typeof CalendarDays; color: string; text: string; bg: string }> = {
  event:    { label: "Event",    Icon: CalendarDays, color: "#7c3aed", text: "text-violet-700", bg: "bg-violet-100" },
  outreach: { label: "Outreach", Icon: Handshake,    color: "#ea580c", text: "text-orange-700", bg: "bg-orange-100" },
};
