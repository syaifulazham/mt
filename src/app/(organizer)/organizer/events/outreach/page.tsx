import type { Metadata } from "next";
import { db } from "@/lib/db";
import { getOrganizerSession } from "@/lib/auth/session";
import { canDeleteOutreach, toOutreachRow } from "@/lib/outreach/server";
import { OutreachListClient } from "@/components/organizer/outreach/OutreachListClient";

export const metadata: Metadata = { title: "Outreach" };
export const dynamic = "force-dynamic";

export default async function OutreachPage() {
  const session = await getOrganizerSession();
  const rows = await db.outreach.findMany({ orderBy: [{ startDate: { sort: "desc", nulls: "first" } }, { createdAt: "desc" }] });
  return <OutreachListClient canDelete={!!session && canDeleteOutreach(session.role)} initial={rows.map(toOutreachRow)} />;
}
