import type { Outreach } from "@prisma/client";
import { getOrganizerSession } from "@/lib/auth/session";
import type { OutreachInput, OutreachRow } from "./shared";

/** Every organizer role but VIEWER, like the Events menu. */
export async function requireOutreachUser() {
  const s = await getOrganizerSession();
  return s && s.role !== "VIEWER" ? s : null;
}

export const canDeleteOutreach = (role: string) => role === "SUPER_ADMIN" || role === "ADMIN";

export function outreachColumns(d: OutreachInput) {
  return { ...d, targetGroups: [...new Set(d.targetGroups.map((g) => g.toUpperCase()))] };
}

export function toOutreachRow(o: Outreach): OutreachRow {
  return {
    id: o.id, sheetNo: o.sheetNo, dateText: o.dateText,
    startDate: o.startDate?.toISOString() ?? null, endDate: o.endDate?.toISOString() ?? null,
    programName: o.programName, location: o.location, outreachType: o.outreachType, mode: o.mode,
    targetGroups: o.targetGroups, vip: o.vip, organizedBy: o.organizedBy, status: o.status,
    activities: o.activities, participantCount: o.participantCount, teacherCount: o.teacherCount,
    address: o.address, city: o.city, state: o.state, postcode: o.postcode,
    latitude: o.latitude, longitude: o.longitude, notes: o.notes, updatedAt: o.updatedAt.toISOString(),
  };
}
