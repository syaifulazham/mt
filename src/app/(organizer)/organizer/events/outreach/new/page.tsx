import type { Metadata } from "next";
import { OutreachForm } from "@/components/organizer/outreach/OutreachForm";

export const metadata: Metadata = { title: "New outreach" };

export default function NewOutreachPage() {
  return <OutreachForm initial={null} />;
}
