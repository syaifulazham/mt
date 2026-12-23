import { redirect } from "next/navigation";
import { OrganizerShell } from "@/components/organizer/OrganizerShell";
import { getOrganizerSession } from "@/lib/auth/session";

export default async function OutreachLayout({ children }: { children: React.ReactNode }) {
  const session = await getOrganizerSession();
  if (!session) redirect("/organizer/login");
  if (session.role === "VIEWER") redirect("/organizer/dashboard");
  return <OrganizerShell userName={session.name} role={session.role}>{children}</OrganizerShell>;
}
