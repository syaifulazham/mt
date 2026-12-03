import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getOrganizerSession } from "@/lib/auth/session";
import { OrganizerShell } from "@/components/organizer/OrganizerShell";
import { db } from "@/lib/db";
import { ArenaMonitorClient } from "@/components/organizer/events/ArenaMonitorClient";

export const metadata: Metadata = { title: "Eptim Drone" };

export default async function EptimDroneMonitorPage({ params }: { params: Promise<{ slug: string }> }) {
  const session = await getOrganizerSession();
  if (!session) redirect("/organizer/login");

  const { slug } = await params;
  const event = await db.event.findUnique({ where: { slug }, select: { id: true, name: true, slug: true } });
  if (!event) redirect("/organizer/events");

  return (
    <OrganizerShell userName={session.name} role={session.role}>
      <ArenaMonitorClient kind="drone" event={event} />
    </OrganizerShell>
  );
}
