import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { requireSurveyAdmin } from "@/lib/survey/server";
import { SurveyFeedbackClient } from "@/components/organizer/survey/SurveyFeedbackClient";

export const metadata: Metadata = { title: "Survey Feedback" };
export const dynamic = "force-dynamic";

export default async function SurveyFeedbackDetailPage({ params }: { params: Promise<{ id: string }> }) {
  if (!(await requireSurveyAdmin())) notFound();
  const { id } = await params;
  if (!(await db.survey.findUnique({ where: { id }, select: { id: true } }))) notFound();
  return <SurveyFeedbackClient id={id} />;
}
