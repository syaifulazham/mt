import { NextRequest, NextResponse } from "next/server";
import { geminiConfigured, geminiModel, organizerActor } from "@/lib/ai";
import type { AiFeature } from "@/lib/ai/features";
import { getOrganizerSession } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { judgingLocked } from "@/lib/judgingStatus";
import {
  draftCriteria, scoreTemplateMapping, type ScoreItem, type SourceLabels, type TemplateDraft,
} from "@/lib/online-score-template";
import {
  WRITE_ROLES, effectiveTemplateId, findSyncTask, prepareSyncTask, templatesWithFit,
  type OnlineSyncSummary, type SyncEc,
} from "@/lib/online-score-sync";

/**
 * The organizer routes behind an online platform's judging panel
 * (OnlineJudgingPanel), shared by Eptim CSI, Eptim FC-1 and Eptim Drone:
 *
 * …/competitions/[ecId]/<platform>-results
 *   GET                                    — items, which templates fit, the template in use, the sync task.
 *   POST { action: "prepare", templateId } — make the sync task use this (assigned, fitting) template.
 *   POST { action: "sync" }                — copy every result into the sync task's scores.
 * …/competitions/[ecId]/<platform>-results/suggest
 *   POST { action: "suggest", mode? }      — best fitting template, or a draft (AI when configured).
 *   POST { action: "create", draft }       — create the reviewed draft (not assigned).
 *   POST { action: "create-default" }      — the default template ("Cipta templat"), reused when it exists.
 * The client assigns a created template through ../judging-templates, then prepares the sync task.
 */

type Ec = SyncEc & { competition: { code: string; name: string } };

export type OnlineSource<C> = {
  /** Log prefix, e.g. "[eptim-csi]". */
  tag: string;
  /** "Eptim CSI" */
  name: string;
  labels: SourceLabels;
  syncLabel: string;
  configured(): boolean;
  load(eventId: string, ecId: string): Promise<C | null>;
  ec(ctx: C): Ec;
  items(ctx: C): ScoreItem[];
  /** Why the competition can't sync now (platform link, items, judging method / lock), or null. */
  blocked(ctx: C): { error: string; message: string; status: number } | null;
  sync(ctx: C, taskId: string): Promise<OnlineSyncSummary>;
  errorMessage(e: unknown): string;
  /** Extra fields for the GET answer. */
  status?(ctx: C): Record<string, unknown>;
  defaultDraft(ctx: C): TemplateDraft;
  ai(ctx: C): {
    feature: AiFeature;
    /** What the competition is, in English, for the prompt. */
    domain: string;
    /** "case", "challenge" */
    itemWord: string;
    /** The platform's details, given to the model as JSON. */
    info: unknown;
    codePrefix: string;
    /** Extra rule for the TIME criterion, or "". */
    timeHint: string;
  };
};

type Params = { params: Promise<{ id: string; ecId: string }> };

export function resultsHandlers<C>(src: OnlineSource<C>) {
  async function GET(_req: NextRequest, { params }: Params) {
    const session = await getOrganizerSession();
    if (!session) return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });
    const { id, ecId } = await params;
    const ctx = await src.load(id, ecId);
    if (!ctx) return NextResponse.json({ error: "NOT_FOUND" }, { status: 404 });
    const ec = src.ec(ctx);
    const items = src.items(ctx);

    const [fits, task] = await Promise.all([templatesWithFit(items, src.labels), findSyncTask(ecId, src.syncLabel)]);
    const assigned = ec.judgingTemplates.map(t => t.judgingTemplateId);
    const templateId = effectiveTemplateId(ec, fits, task?.judgingTemplateId ?? null);
    const teamsScored = task
      ? (await db.judgingScore.groupBy({ by: ["teamId"], where: { judgingTaskId: task.id } })).length
      : 0;

    return NextResponse.json({
      ...(src.status?.(ctx) ?? {}),
      items,
      templates: fits.map(t => ({ id: t.id, name: t.name, code: t.code, criteria: t.criterions.length, fit: t.fit, assigned: assigned.includes(t.id) })),
      assigned,
      templateId,
      syncLabel: src.syncLabel,
      task: task && {
        id: task.id, templateId: task.judgingTemplateId, template: task.judgingTemplate,
        scores: task._count.scores, teamsScored, updatedAt: task.updatedAt, completedAt: task.completedAt,
      },
      configLocked: !!ec.configLockedAt,
      judgingStatus: ec.judgingStatus,
      judgingMethod: ec.judgingMethod,
      blocked: src.blocked(ctx)?.message ?? null,
      canManage: WRITE_ROLES.includes(session.role),
    }, { headers: { "Cache-Control": "no-store" } });
  }

  async function POST(req: NextRequest, { params }: Params) {
    const session = await getOrganizerSession();
    if (!session) return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });
    if (!WRITE_ROLES.includes(session.role)) return NextResponse.json({ error: "FORBIDDEN" }, { status: 403 });
    const { id, ecId } = await params;
    const body = await req.json().catch(() => ({})) as { action?: string; templateId?: string };
    const ctx = await src.load(id, ecId);
    if (!ctx) return NextResponse.json({ error: "NOT_FOUND" }, { status: 404 });
    const ec = src.ec(ctx);
    const items = src.items(ctx);

    if (body.action === "prepare") {
      if (!body.templateId) return NextResponse.json({ error: "MISSING_TEMPLATE_ID" }, { status: 400 });
      if (!ec.judgingTemplates.some(t => t.judgingTemplateId === body.templateId))
        return NextResponse.json({ error: "TEMPLATE_NOT_ASSIGNED", message: "Templat belum ditetapkan pada pertandingan ini." }, { status: 400 });
      const fit = (await templatesWithFit(items, src.labels)).find(t => t.id === body.templateId);
      if (!fit) return NextResponse.json({ error: "TEMPLATE_NOT_FOUND" }, { status: 404 });
      if (fit.fit) return NextResponse.json({ error: "TEMPLATE_NOT_SUITABLE", message: `Templat tidak sesuai untuk keputusan ${src.labels.short}: ${fit.fit}` }, { status: 409 });
      const task = await findSyncTask(ecId, src.syncLabel);
      // Moving the sync task to another template rewrites its scores — not while judging is frozen.
      if (task && task.judgingTemplateId !== body.templateId && judgingLocked(ec.judgingStatus))
        return NextResponse.json({ error: "JUDGING_LOCKED", message: "Penghakiman telah dikunci; templat sync tidak boleh ditukar." }, { status: 423 });
      if (!task && judgingLocked(ec.judgingStatus))
        return NextResponse.json({ error: "JUDGING_LOCKED", message: "Penghakiman telah dikunci." }, { status: 423 });
      const out = await prepareSyncTask(ec.id, body.templateId, src.syncLabel);
      console.info(`${src.tag} ${session.name || session.email} set sync template ${fit.code} on ec ${ecId} (cleared ${out.cleared})`);
      return NextResponse.json(out);
    }

    if (body.action !== "sync") return NextResponse.json({ error: "INVALID_ACTION" }, { status: 400 });
    if (!src.configured()) return NextResponse.json({ error: `${src.name} belum dikonfigurasi.` }, { status: 503 });
    const blocked = src.blocked(ctx);
    if (blocked) return NextResponse.json(blocked, { status: blocked.status });

    const [fits, existing] = await Promise.all([templatesWithFit(items, src.labels), findSyncTask(ecId, src.syncLabel)]);
    const templateId = effectiveTemplateId(ec, fits, existing?.judgingTemplateId ?? null);
    if (!templateId)
      return NextResponse.json({ error: "NO_SUITABLE_TEMPLATE", message: "Tiada templat yang sesuai ditetapkan. Pilih templat, cipta templat atau gunakan Bantuan AI dahulu." }, { status: 409 });
    if (existing?.completedAt)
      return NextResponse.json({ error: "TASK_COMPLETED", message: `Tugas "${src.syncLabel}" telah diumumkan selesai; buka semula untuk menyelaraskan.` }, { status: 423 });

    const { task } = await prepareSyncTask(ec.id, templateId, src.syncLabel);
    try {
      const summary = await src.sync(ctx, task!.id);
      console.info(`${src.tag} ${session.name || session.email} synced ec ${ecId}: +${summary.created} ~${summary.updated} -${summary.cleared}, ${summary.unmatched.length} unmatched`);
      return NextResponse.json(summary);
    } catch (e) {
      const err = e as { status?: number };
      console.error(`${src.tag} results sync failed:`, e);
      return NextResponse.json({ error: "SYNC_FAILED", message: src.errorMessage(e) }, { status: err.status === 409 ? 409 : 502 });
    }
  }

  return { GET, POST };
}

function cleanDraft(raw: unknown): TemplateDraft | null {
  const d = raw as Partial<TemplateDraft> | null;
  if (!d || typeof d !== "object" || !Array.isArray(d.criterions)) return null;
  const num = (v: unknown) => (v === null || v === undefined || v === "" || !Number.isFinite(Number(v)) ? null : Number(v));
  return {
    name: String(d.name ?? "").trim().slice(0, 120),
    code: String(d.code ?? "").trim().toUpperCase().replace(/\s+/g, "-").replace(/[^A-Z0-9._-]/g, "").slice(0, 24),
    description: String(d.description ?? "").trim().slice(0, 500),
    criterions: d.criterions.slice(0, 20).map(c => ({
      name: String(c?.name ?? "").trim().slice(0, 200),
      type: c?.type === "TIME" ? "TIME" as const : "NUMBER" as const,
      minScore: c?.type === "TIME" ? null : num(c?.minScore),
      maxScore: c?.type === "TIME" ? null : num(c?.maxScore),
      maxTime: c?.type === "TIME" ? (num(c?.maxTime) != null ? Math.round(num(c?.maxTime)!) : null) : null,
    })).filter(c => c.name),
  };
}

/** Create a template from a draft, under its code or CODE-2, CODE-3… when taken. */
async function createTemplate(draft: TemplateDraft) {
  const taken = new Set((await db.judgingTemplate.findMany({ where: { code: { startsWith: draft.code } }, select: { code: true } })).map(t => t.code));
  let code = draft.code;
  for (let n = 2; taken.has(code); n++) code = `${draft.code}-${n}`;
  return db.judgingTemplate.create({
    data: {
      name: draft.name, code, description: draft.description || null,
      criterions: { create: draft.criterions.map((c, i) => ({ ...c, order: i })) },
    },
    select: { id: true, name: true, code: true, description: true, _count: { select: { criterions: true } } },
  });
}

export function suggestHandler<C>(src: OnlineSource<C>) {
  return async function POST(req: NextRequest, { params }: Params) {
    const session = await getOrganizerSession();
    if (!session) return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });
    if (!WRITE_ROLES.includes(session.role)) return NextResponse.json({ error: "FORBIDDEN" }, { status: 403 });
    const { id, ecId } = await params;
    const body = await req.json().catch(() => ({})) as { action?: string; mode?: string; draft?: unknown };
    const ctx = await src.load(id, ecId);
    if (!ctx) return NextResponse.json({ error: "NOT_FOUND" }, { status: 404 });
    const ec = src.ec(ctx);
    const items = src.items(ctx);
    const { labels } = src;
    if (items.length === 0)
      return NextResponse.json({ error: "NO_ITEMS", message: `Tiada ${labels.item} ${labels.short} dipilih untuk pertandingan ini.` }, { status: 409 });

    if (body.action === "create" || body.action === "create-default") {
      // Assigning it would be refused anyway — don't leave an orphan template behind.
      if (ec.configLockedAt) return NextResponse.json({ error: "CONFIG_LOCKED", message: "Konfigurasi dikunci." }, { status: 409 });
      const draft = body.action === "create" ? cleanDraft(body.draft) : src.defaultDraft(ctx);
      if (!draft || !draft.name || !draft.code) return NextResponse.json({ error: "MISSING_FIELDS", message: "Nama dan kod templat diperlukan." }, { status: 400 });
      const m = scoreTemplateMapping(draftCriteria(draft), items, labels);
      if (!m.ok) return NextResponse.json({ error: "TEMPLATE_NOT_SUITABLE", message: m.reason }, { status: 409 });

      if (body.action === "create-default") {
        // One click twice must not leave two copies: reuse a fitting template made from this default.
        const reuse = (await templatesWithFit(items, labels))
          .find(t => !t.fit && (t.code === draft.code || t.code.startsWith(`${draft.code}-`)));
        if (reuse) return NextResponse.json({ template: { id: reuse.id, name: reuse.name, code: reuse.code }, reused: true });
      }
      const template = await createTemplate(draft);
      console.info(`${src.tag} ${session.name || session.email} created judging template ${template.code} for ec ${ecId}`);
      return NextResponse.json({ template, reused: false }, { status: 201 });
    }

    if (body.action !== "suggest") return NextResponse.json({ error: "INVALID_ACTION" }, { status: 400 });
    const forceDraft = body.mode === "draft";
    const fits = await templatesWithFit(items, labels);
    const candidates = fits.filter(t => !t.fit);
    const fallback = src.defaultDraft(ctx);
    const assigned = new Set(ec.judgingTemplates.map(t => t.judgingTemplateId));
    const deterministic = () => !forceDraft && candidates.length
      ? { kind: "match" as const, templateId: (candidates.find(t => assigned.has(t.id)) ?? candidates[0]).id, reason: `Templat pertama yang boleh menyimpan keputusan ${labels.short}.` }
      : { kind: "draft" as const, draft: fallback, reason: `Templat lalai: satu skor bagi setiap ${labels.item} dan jumlah masa.` };

    if (!geminiConfigured()) return NextResponse.json({ ...deterministic(), ai: false, note: "AI tidak dikonfigurasi (GEMINI_API_KEY); cadangan dibuat tanpa AI." });

    const ai = src.ai(ctx);
    const w = ai.itemWord;
    const candidateList = candidates.slice(0, 40).map(t => ({
      id: t.id, name: t.name, code: t.code, description: t.description?.slice(0, 200) ?? null, assignedToThisCompetition: assigned.has(t.id),
      criteria: [...t.criterions].sort((a, b) => a.order - b.order).map(c => ({ name: c.name, type: c.type, maxScore: c.maxScore, maxTime: c.maxTime })),
    }));
    const codeRule = `code UPPERCASE, max 16 chars, letters/digits/hyphen, starting with "${ai.codePrefix}-"`;

    const instruction = `You help the organiser of Malaysia Techlympics pick the judging template that will store the results of an online ${ai.domain}.
The results are copied into the template automatically, so the template must have this shape:
- either one NUMBER criterion per ${w}, whose name contains the ${w}'s exact title (e.g. "Skor: <${w} title>"), minScore 0 and maxScore = the ${w}'s maxScore (null when unknown);
- or exactly one NUMBER criterion holding the total score of every ${w} (maxScore = sum of ${w} maxScores, null when unknown);
- optionally one TIME criterion "Masa Rasmi" (total run time of every ${w}, maxTime in seconds, maxScore null) — rankings break score ties on the shorter time.${ai.timeHint ? ` ${ai.timeHint}` : ""}
- no other criteria (no SINGLE_OPTION / MULTIPLE_OPTION).
Teams are ranked by the sum of NUMBER criteria, so per-${w} criteria give the organiser a breakdown per ${w}.

Competition: ${JSON.stringify(ai.info)}

${forceDraft || candidateList.length === 0
    ? `Draft a NEW template. Write names and description in Bahasa Malaysia. ${codeRule}.`
    : `Existing templates that already have a valid shape: ${JSON.stringify(candidateList)}
Choose the one that best suits this competition (prefer one whose names refer to these ${w}s or to this competition, one already assigned, and per-${w} breakdowns). If none of them really suits it (e.g. they are named for another competition's ${w}s), draft a NEW template instead (Bahasa Malaysia; ${codeRule}).`}

Return ONLY JSON, one of:
{"choice":"existing","templateId":"<id from the list>","reason":"<one or two sentences in Bahasa Malaysia>"}
{"choice":"new","reason":"<one or two sentences in Bahasa Malaysia>","template":{"name":"...","code":"...","description":"...","criterions":[{"name":"...","type":"NUMBER"|"TIME","minScore":number|null,"maxScore":number|null,"maxTime":number|null}]}}`;

    try {
      const model = geminiModel({ feature: ai.feature, actor: organizerActor(session), eventId: id, eventCompetitionId: ecId }, {
        model: "gemini-2.5-flash",
        generationConfig: { responseMimeType: "application/json", temperature: 0.3 },
      });
      const result = await model.generateContent(instruction);
      const raw = JSON.parse(result.response.text().trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/i, "")) as {
        choice?: string; templateId?: string; reason?: string; template?: unknown;
      };
      const reason = typeof raw.reason === "string" ? raw.reason.slice(0, 600) : "";

      if (raw.choice === "existing" && !forceDraft) {
        const pick = candidates.find(t => t.id === raw.templateId);
        if (pick) return NextResponse.json({ kind: "match", templateId: pick.id, reason, ai: true });
      }
      if (raw.choice === "new" || forceDraft || candidates.length === 0) {
        const draft = cleanDraft(raw.template);
        if (draft && draft.name && draft.code && scoreTemplateMapping(draftCriteria(draft), items, labels).ok)
          return NextResponse.json({ kind: "draft", draft, reason, ai: true });
        return NextResponse.json({
          kind: "draft", draft: fallback, ai: true,
          reason: "Draf AI tidak mengikut bentuk yang diperlukan; templat lalai dicadangkan.",
        });
      }
      return NextResponse.json({ ...deterministic(), ai: true, note: "Jawapan AI tidak sah; cadangan dibuat tanpa AI." });
    } catch (e) {
      console.error(`${src.tag} AI template suggestion failed:`, e);
      return NextResponse.json({ ...deterministic(), ai: false, note: "AI gagal dihubungi; cadangan dibuat tanpa AI." });
    }
  };
}
