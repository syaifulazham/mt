import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { canDeleteOutreach, outreachColumns, requireOutreachUser, toOutreachRow } from "@/lib/outreach/server";
import { parseOutreachInput } from "@/lib/outreach/shared";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(_req: NextRequest, { params }: Ctx) {
  if (!(await requireOutreachUser())) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const row = await db.outreach.findUnique({ where: { id: (await params).id } });
  if (!row) return NextResponse.json({ error: "Not found." }, { status: 404 });
  return NextResponse.json({ outreach: toOutreachRow(row) });
}

export async function PATCH(req: NextRequest, { params }: Ctx) {
  if (!(await requireOutreachUser())) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const parsed = parseOutreachInput(await req.json().catch(() => null));
  if ("error" in parsed) return NextResponse.json({ error: parsed.error }, { status: 400 });
  const { id } = await params;
  if (!(await db.outreach.findUnique({ where: { id }, select: { id: true } })))
    return NextResponse.json({ error: "Not found." }, { status: 404 });
  const row = await db.outreach.update({ where: { id }, data: outreachColumns(parsed.data) });
  return NextResponse.json({ outreach: toOutreachRow(row) });
}

export async function DELETE(_req: NextRequest, { params }: Ctx) {
  const user = await requireOutreachUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!canDeleteOutreach(user.role)) return NextResponse.json({ error: "Only admins can delete outreach records." }, { status: 403 });
  const { count } = await db.outreach.deleteMany({ where: { id: (await params).id } });
  if (!count) return NextResponse.json({ error: "Not found." }, { status: 404 });
  return NextResponse.json({ ok: true });
}
