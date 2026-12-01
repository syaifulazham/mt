import type { Metadata } from "next";
import { SurveyListClient } from "@/components/organizer/survey/SurveyListClient";

export const metadata: Metadata = { title: "Survey Feedback" };

export default function SurveyFeedbackPage() {
  return <SurveyListClient mode="feedback" />;
}
