import { redirect } from "next/navigation";
import { OrganizerShell } from "@/components/organizer/OrganizerShell";
import { getOrganizerSession } from "@/lib/auth/session";

export default async function SurveyLayout({ children }: { children: React.ReactNode }) {
  const session = await getOrganizerSession();
  if (!session) redirect("/organizer/login");
  if (session.role !== "SUPER_ADMIN" && session.role !== "ADMIN") redirect("/organizer/dashboard");
  return <OrganizerShell userName={session.name} role={session.role}>{children}</OrganizerShell>;
}
