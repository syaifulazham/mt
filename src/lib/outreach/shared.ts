// Outreach records — shared by the API, the organizer pages and the sheet import.
import { z } from "zod";

export const OUTREACH_MODES = ["PHYSICAL", "ONLINE", "HYBRID"] as const;
export const OUTREACH_STATUSES = ["IN_DISCUSSION", "CONFIRMED", "COMPLETED", "CANCELLED"] as const;
export type OutreachModeKey = (typeof OUTREACH_MODES)[number];
export type OutreachStatusKey = (typeof OUTREACH_STATUSES)[number];

export const MODE_LABEL: Record<OutreachModeKey, string> = { PHYSICAL: "Fizikal", ONLINE: "Online", HYBRID: "Hibrid" };
export const STATUS_LABEL: Record<OutreachStatusKey, string> = {
  IN_DISCUSSION: "In discussion", CONFIRMED: "Confirmed", COMPLETED: "Completed", CANCELLED: "Cancelled",
};

/** KUMPULAN SASAR values used in the sheet. */
export const TARGET_GROUPS = ["RENDAH", "MENENGAH", "GURU", "BELIA", "AWAM"] as const;

/** JENIS OUTREACH values used in the sheet (the field stays free text). */
export const OUTREACH_TYPES = [
  "SCHOOL OUTREACH", "TEACHERS TRAINING", "MINI TECHLYMPICS", "SPECIAL OUTREACH", "YOUTH OUTREACH",
  "MOSTI CARES", "MOSTI/ MIGHT EVENT", "PPKI CATEGORY",
];

export const MY_STATES = [
  "Johor", "Kedah", "Kelantan", "Melaka", "Negeri Sembilan", "Pahang", "Perak", "Perlis", "Pulau Pinang",
  "Sabah", "Sarawak", "Selangor", "Terengganu", "Kuala Lumpur", "Labuan", "Putrajaya",
];
/** NEGERI for online programmes, as the sheet writes it. */
export const ONLINE_STATE = "Atas Talian";

export type OutreachRow = {
  id: string;
  sheetNo: number | null;
  dateText: string | null;
  startDate: string | null;
  endDate: string | null;
  programName: string;
  location: string | null;
  outreachType: string | null;
  mode: OutreachModeKey | null;
  targetGroups: string[];
  vip: string | null;
  organizedBy: string | null;
  status: OutreachStatusKey | null;
  activities: string | null;
  participantCount: number | null;
  teacherCount: number | null;
  address: string | null;
  city: string | null;
  state: string | null;
  postcode: string | null;
  latitude: number | null;
  longitude: number | null;
  notes: string | null;
  updatedAt: string;
};

const text = (max = 500) =>
  z.string().trim().max(max).nullish().transform((v) => (v ? v : null));
const count = z.number().int().min(0).max(10_000_000).nullish().transform((v) => v ?? null);
const date = z.string().nullish().transform((v, ctx) => {
  if (!v) return null;
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) { ctx.addIssue({ code: "custom", message: "Invalid date." }); return z.NEVER; }
  return d;
});

export const outreachInput = z.object({
  programName: z.string().trim().min(1, "Program name is required.").max(300),
  dateText: text(100),
  startDate: date,
  endDate: date,
  location: text(),
  outreachType: text(100),
  mode: z.enum(OUTREACH_MODES).nullish().transform((v) => v ?? null),
  targetGroups: z.array(z.string().trim().min(1).max(40)).max(20).default([]),
  vip: text(300),
  organizedBy: text(200),
  status: z.enum(OUTREACH_STATUSES).nullish().transform((v) => v ?? null),
  activities: text(2000),
  participantCount: count,
  teacherCount: count,
  address: text(),
  city: text(120),
  state: text(80),
  postcode: text(10),
  latitude: z.number().min(-90).max(90).nullish().transform((v) => v ?? null),
  longitude: z.number().min(-180).max(180).nullish().transform((v) => v ?? null),
  notes: text(4000),
}).refine((v) => (v.latitude == null) === (v.longitude == null), { message: "Latitude and longitude go together." })
  .refine((v) => !v.startDate || !v.endDate || v.endDate >= v.startDate, { message: "End date is before start date." });

export type OutreachInput = z.infer<typeof outreachInput>;

export function parseOutreachInput(body: unknown): { data: OutreachInput } | { error: string } {
  const r = outreachInput.safeParse(body);
  return r.success ? { data: r.data } : { error: r.error.issues[0]?.message ?? "Invalid input." };
}

/** "24 Jun 2026" or "24–27 Jun 2026", falling back to the sheet's TARIKH text. */
export function outreachDateLabel(r: Pick<OutreachRow, "startDate" | "endDate" | "dateText">): string {
  if (!r.startDate) return r.dateText ?? "—";
  const f = (iso: string, o: Intl.DateTimeFormatOptions) =>
    new Date(iso).toLocaleDateString("en-MY", { ...o, timeZone: "Asia/Kuala_Lumpur" });
  const full = { day: "numeric", month: "short", year: "numeric" } as const;
  if (!r.endDate || f(r.endDate, full) === f(r.startDate, full)) return f(r.startDate, full);
  return `${f(r.startDate, { day: "numeric", month: "short" })} – ${f(r.endDate, full)}`;
}
