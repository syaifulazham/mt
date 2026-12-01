import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { displayStatus, loadSurvey, requireSurveyAdmin, toInput } from "@/lib/survey/server";
import { SurveyComposer } from "@/components/organizer/survey/SurveyComposer";

export const metadata: Metadata = { title: "Compose Survey" };
export const dynamic = "force-dynamic";

// /organizer/survey/create/new composes a new survey; nothing is stored until it is saved.
export default async function ComposeSurveyPage({ params }: { params: Promise<{ id: string }> }) {
  if (!(await requireSurveyAdmin())) notFound();
  const { id } = await params;
  const [survey, responses, states, events] = await Promise.all([
    id === "new" ? null : loadSurvey(id),
    id === "new" ? 0 : db.surveyResponse.count({ where: { surveyId: id } }),
    db.state.findMany({ where: { country: { codeIso2: "MY" } }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
    db.event.findMany({ select: { id: true, name: true }, orderBy: { startDate: "desc" }, take: 200 }),
  ]);
  if (id !== "new" && !survey) notFound();
  return (
    <SurveyComposer
      key={id}
      initialId={survey?.id ?? null}
      initialStatus={survey ? displayStatus(survey) : "DRAFT"}
      initialResponses={responses}
      initial={survey ? toInput(survey) : null}
      states={states}
      events={events}
    />
  );
}
