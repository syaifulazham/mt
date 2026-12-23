import { db } from "@/lib/db";
import type { OverviewItem } from "@/components/organizer/overview/shared";
import { STATUS_LABEL, outreachDateLabel } from "./shared";

/** "venue, address, city" without parts another part already contains. */
const placeText = (parts: (string | null)[]) => {
  const xs = parts.map((p) => p?.trim()).filter((p): p is string => !!p);
  const keep = xs.filter((p, i) => !xs.some((q, j) => j !== i && q.toLowerCase().includes(p.toLowerCase()) && (q.length > p.length || j < i)));
  return keep.join(", ") || null;
};

const fmtDate = (d: Date | null) =>
  d ? d.toLocaleDateString("en-MY", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kuala_Lumpur" }) : null;

/** Every event and outreach record for Events → Overview (with or without coordinates). */
export async function loadOverviewItems(): Promise<OverviewItem[]> {
  const [events, outreach] = await Promise.all([
    db.event.findMany({
      orderBy: [{ startDate: { sort: "desc", nulls: "last" } }],
      select: {
        id: true, slug: true, name: true, scope: true, status: true, venue: true, address: true, city: true,
        latitude: true, longitude: true, startDate: true, endDate: true, state: { select: { name: true } },
      },
    }),
    db.outreach.findMany({ orderBy: [{ startDate: { sort: "desc", nulls: "last" } }] }),
  ]);

  return [
    ...events.map((e): OverviewItem => {
      const start = fmtDate(e.startDate), end = fmtDate(e.endDate);
      return {
        kind: "event", id: e.id, name: e.name, href: `/organizer/events/${e.slug}`,
        lat: e.latitude, lng: e.longitude,
        date: start ? (end && end !== start ? `${start} – ${end}` : start) : null,
        sortDate: e.startDate?.toISOString() ?? null,
        place: placeText([e.venue, e.address, e.city]),
        state: e.state?.name ?? null,
        tags: [e.scope, e.status].filter(Boolean),
        archived: e.status === "ARCHIVE",
        details: [],
      };
    }),
    ...outreach.map((o): OverviewItem => ({
      kind: "outreach", id: o.id, name: o.programName, href: `/organizer/events/outreach/${o.id}`,
      lat: o.latitude, lng: o.longitude,
      date: outreachDateLabel({ startDate: o.startDate?.toISOString() ?? null, endDate: o.endDate?.toISOString() ?? null, dateText: o.dateText }),
      sortDate: o.startDate?.toISOString() ?? null,
      place: placeText([o.location, o.address, o.city]),
      state: o.state,
      tags: [o.outreachType, o.status ? STATUS_LABEL[o.status] : null].filter((t): t is string => !!t),
      archived: o.status === "CANCELLED",
      details: [
        ...(o.organizedBy ? [["Anjuran", o.organizedBy] as [string, string]] : []),
        ...(o.participantCount != null ? [["Peserta", o.participantCount.toLocaleString("en-MY")] as [string, string]] : []),
        ...(o.targetGroups.length ? [["Sasaran", o.targetGroups.join(", ")] as [string, string]] : []),
        ...(o.activities ? [["Aktiviti", o.activities] as [string, string]] : []),
      ],
    })),
  ];
}
