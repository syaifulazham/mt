import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { SurveyForm } from "@/components/survey/SurveyForm";
import { portalSurvey } from "@/lib/survey/respond";
import { participantRespondent } from "@/lib/survey/respondent-session";
import { SURVEY_TEXT } from "@/lib/survey/shared";
import { safeNext } from "@/lib/survey/cert-gate";

export const metadata: Metadata = { title: "Kaji Selidik" };
export const dynamic = "force-dynamic";

export default async function ParticipantSurveyPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ gate?: string; next?: string }> }) {
  const who = await participantRespondent();
  if (!who) redirect("/participant/sign-in");
  const { id } = await params;
  const survey = await portalSurvey(id, who);
  if (!survey) notFound();
  const sp = await searchParams;
  const fromCert = sp.gate === "cert";
  const next = fromCert ? safeNext(sp.next) : null;
  return (
    <div className="max-w-2xl space-y-4">
      <Link href="/participant/surveys" className="inline-block text-sm text-zinc-500 hover:underline dark:text-zinc-400">← {SURVEY_TEXT.ms.back}</Link>
      <SurveyForm survey={survey} endpoint={`/api/v2/participant/surveys/${id}`} lang="ms" certGate={fromCert} next={next} />
    </div>
  );
}
