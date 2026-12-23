import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { outreachColumns, requireOutreachUser, toOutreachRow } from "@/lib/outreach/server";
import { parseOutreachInput } from "@/lib/outreach/shared";

export async function GET() {
  if (!(await requireOutreachUser())) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const rows = await db.outreach.findMany({ orderBy: [{ startDate: { sort: "desc", nulls: "first" } }, { createdAt: "desc" }] });
  return NextResponse.json({ outreach: rows.map(toOutreachRow) });
}

export async function POST(req: NextRequest) {
  const user = await requireOutreachUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const parsed = parseOutreachInput(await req.json().catch(() => null));
  if ("error" in parsed) return NextResponse.json({ error: parsed.error }, { status: 400 });
  const row = await db.outreach.create({ data: { ...outreachColumns(parsed.data), createdById: user.id } });
  return NextResponse.json({ outreach: toOutreachRow(row) });
}
