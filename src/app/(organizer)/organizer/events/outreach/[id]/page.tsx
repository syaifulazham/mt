import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { toOutreachRow } from "@/lib/outreach/server";
import { OutreachForm } from "@/components/organizer/outreach/OutreachForm";

export const metadata: Metadata = { title: "Edit outreach" };

export default async function EditOutreachPage({ params }: { params: Promise<{ id: string }> }) {
  const row = await db.outreach.findUnique({ where: { id: (await params).id } });
  if (!row) notFound();
  return <OutreachForm initial={toOutreachRow(row)} />;
}
