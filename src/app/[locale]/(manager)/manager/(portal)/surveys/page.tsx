import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { PortalSurveyList } from "@/components/survey/PortalSurveyList";
import { portalSurveys } from "@/lib/survey/respond";
import { managerRespondent } from "@/lib/survey/respondent-session";

export const metadata: Metadata = { title: "Surveys" };
export const dynamic = "force-dynamic";

export default async function ManagerSurveysPage({ params }: { params: Promise<{ locale: string }> }) {
  const who = await managerRespondent();
  if (!who) redirect("/manager/sign-in");
  const { locale } = await params;
  return <PortalSurveyList surveys={await portalSurveys(who)} base="/manager/surveys" lang={locale === "en" ? "en" : "ms"} />;
}
