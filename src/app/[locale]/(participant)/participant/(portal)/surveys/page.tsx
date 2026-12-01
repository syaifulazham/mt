import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { PortalSurveyList } from "@/components/survey/PortalSurveyList";
import { portalSurveys } from "@/lib/survey/respond";
import { participantRespondent } from "@/lib/survey/respondent-session";

export const metadata: Metadata = { title: "Kaji Selidik" };
export const dynamic = "force-dynamic";

export default async function ParticipantSurveysPage() {
  const who = await participantRespondent();
  if (!who) redirect("/participant/sign-in");
  return <PortalSurveyList surveys={await portalSurveys(who)} base="/participant/surveys" lang="ms" />;
}
