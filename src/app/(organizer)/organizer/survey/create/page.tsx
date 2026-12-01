import type { Metadata } from "next";
import { SurveyListClient } from "@/components/organizer/survey/SurveyListClient";

export const metadata: Metadata = { title: "Surveys" };

export default function SurveyCreatePage() {
  return <SurveyListClient mode="create" />;
}
