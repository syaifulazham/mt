import type { Metadata } from "next";
import { PublicSurvey } from "@/components/survey/PublicSurvey";
import { emailSurvey } from "@/lib/survey/respond";

// The link in a survey email. Personal to one recipient, so never indexed and
// never leaked through the Referer header.
export const metadata: Metadata = {
  title: "Kaji Selidik — Malaysia Techlympics",
  robots: { index: false, follow: false, nocache: true },
  referrer: "no-referrer",
};
export const dynamic = "force-dynamic";

export default async function EmailSurveyPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const r = await emailSurvey(token);
  return <PublicSurvey survey={r?.view ?? null} name={r?.name ?? null} token={token} />;
}
