import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { SurveyForm } from "@/components/survey/SurveyForm";
import { portalSurvey } from "@/lib/survey/respond";
import { participantRespondent } from "@/lib/survey/respondent-session";
import { SURVEY_TEXT } from "@/lib/survey/shared";

export const metadata: Metadata = { title: "Kaji Selidik" };
export const dynamic = "force-dynamic";

export default async function ParticipantSurveyPage({ params }: { params: Promise<{ id: string }> }) {
  const who = await participantRespondent();
  if (!who) redirect("/participant/sign-in");
  const { id } = await params;
  const survey = await portalSurvey(id, who);
  if (!survey) notFound();
  return (
    <div className="max-w-2xl space-y-4">
      <Link href="/participant/surveys" className="inline-block text-sm text-zinc-500 hover:underline dark:text-zinc-400">← {SURVEY_TEXT.ms.back}</Link>
      <SurveyForm survey={survey} endpoint={`/api/v2/participant/surveys/${id}`} lang="ms" />
    </div>
  );
}
