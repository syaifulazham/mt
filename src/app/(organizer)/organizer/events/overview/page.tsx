import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getOrganizerSession } from "@/lib/auth/session";
import { OrganizerShell } from "@/components/organizer/OrganizerShell";
import { OverviewClient } from "@/components/organizer/overview/OverviewClient";
import { loadOverviewItems } from "@/lib/outreach/overview";

export const metadata: Metadata = { title: "Overview" };
export const dynamic = "force-dynamic";

export default async function OverviewPage() {
  const session = await getOrganizerSession();
  if (!session) redirect("/organizer/login");
  if (session.role === "VIEWER") redirect("/organizer/dashboard");

  const items = await loadOverviewItems();

  return (
    <OrganizerShell userName={session.name} role={session.role}>
      <OverviewClient items={items} />
    </OrganizerShell>
  );
}
