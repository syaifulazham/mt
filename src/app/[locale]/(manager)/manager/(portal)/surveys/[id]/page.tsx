import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { SurveyForm } from "@/components/survey/SurveyForm";
import { portalSurvey } from "@/lib/survey/respond";
import { managerRespondent } from "@/lib/survey/respondent-session";
import { SURVEY_TEXT } from "@/lib/survey/shared";

export const metadata: Metadata = { title: "Survey" };
export const dynamic = "force-dynamic";

export default async function ManagerSurveyPage({ params }: { params: Promise<{ locale: string; id: string }> }) {
  const who = await managerRespondent();
  if (!who) redirect("/manager/sign-in");
  const { locale, id } = await params;
  const lang = locale === "en" ? "en" : "ms";
  const survey = await portalSurvey(id, who);
  if (!survey) notFound();
  return (
    <div className="max-w-2xl space-y-4">
      <Link href="/manager/surveys" className="inline-block text-sm text-zinc-500 hover:underline dark:text-zinc-400">← {SURVEY_TEXT[lang].back}</Link>
      <SurveyForm survey={survey} endpoint={`/api/v2/manager/surveys/${id}`} lang={lang} />
    </div>
  );
}
