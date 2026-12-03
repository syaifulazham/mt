import type { CriterionType } from "@prisma/client";

/**
 * Which judging templates can hold an online platform's results (Eptim CSI
 * cases, Eptim FC-1 / Drone challenges), and how each criterion is filled by
 * the platform's "Selaraskan keputusan" sync. Pure — shared by the server and
 * the organizer's review dialog.
 *
 * A template fits when it has only NUMBER / TIME criteria and:
 *   - either one NUMBER criterion per configured item (case / challenge), each
 *     naming its item (e.g. "Skor: Misteri Dapur Restoran"), or a single NUMBER
 *     criterion that takes the total over every item;
 *   - at most one TIME criterion, which takes the total time of the runs whose
 *     scores were taken.
 * Rankings sum every NUMBER criterion, so both shapes rank by total score,
 * ties going to the shorter total time.
 */

/** How the platform and its scored items are named in messages. */
export type SourceLabels = {
  /** "CSI", "FC-1", "Drone" — in "tidak boleh diisi daripada …" */
  short: string;
  /** "kes", "cabaran" */
  item: string;
};

export type ScoreItem = { id: string; slug: string; title: string; maxScore: number | null };

export type ScoreTemplateCriterion = {
  id?: string; name: string; type: CriterionType; order: number;
  minScore: number | null; maxScore: number | null; maxTime: number | null;
};

export type CriterionSource =
  | { kind: "case"; caseId: string; caseTitle: string }
  | { kind: "total" }
  | { kind: "time" };

export type ScoreTemplateMapping =
  | { ok: true; mode: "per-case" | "total"; criteria: (ScoreTemplateCriterion & { source: CriterionSource })[] }
  | { ok: false; reason: string };

const norm = (s: string) =>
  s.normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/** Prefix words a criterion may put before the item name ("Skor: …", "Markah kes …"). */
const PREFIX = /^(?:(?:skor|markah|mata|score|points?|kes|case|cabaran|challenge|jumlah|total)\s+)+/;

/** Does the criterion name refer to this item? */
function namesItem(criterionName: string, c: ScoreItem): boolean {
  const n = norm(criterionName);
  const title = norm(c.title), slug = norm(c.slug);
  if ((title && n.includes(title)) || (slug && n.includes(slug))) return true;
  const rest = n.replace(PREFIX, "");
  return rest.length >= 6 && (title.includes(rest) || slug.includes(rest));
}

export function scoreTemplateMapping(
  criteria: ScoreTemplateCriterion[], items: ScoreItem[], labels: SourceLabels,
): ScoreTemplateMapping {
  const { short, item } = labels;
  if (items.length === 0) return { ok: false, reason: `Tiada ${item} ${short} dipilih untuk pertandingan ini` };
  const sorted = [...criteria].sort((a, b) => a.order - b.order);
  if (sorted.length === 0) return { ok: false, reason: "Templat tiada kriteria" };
  const options = sorted.filter(c => c.type !== "NUMBER" && c.type !== "TIME");
  if (options.length) return { ok: false, reason: `Kriteria "${options[0].name}" jenis pilihan — tidak boleh diisi daripada ${short}` };
  const numbers = sorted.filter(c => c.type === "NUMBER");
  const times = sorted.filter(c => c.type === "TIME");
  if (numbers.length === 0) return { ok: false, reason: "Tiada kriteria skor (NUMBER)" };
  if (times.length > 1) return { ok: false, reason: `${times.length} kriteria masa (maksimum 1)` };
  const negative = numbers.find(c => c.minScore != null && c.minScore > 0);
  if (negative) return { ok: false, reason: `"${negative.name}" bermula pada ${negative.minScore} (perlu 0)` };

  // Per item: every NUMBER criterion names exactly one item, every item named once.
  const matches = numbers.map(n => items.filter(c => namesItem(n.name, c)));
  const perItem = numbers.length === items.length
    && matches.every(m => m.length === 1)
    && new Set(matches.map(m => m[0].id)).size === items.length;

  let mode: "per-case" | "total";
  const sources = new Map<ScoreTemplateCriterion, CriterionSource>();
  if (perItem) {
    mode = "per-case";
    for (let i = 0; i < numbers.length; i++) {
      const c = matches[i][0];
      if (numbers[i].maxScore != null && c.maxScore != null && numbers[i].maxScore! < c.maxScore)
        return { ok: false, reason: `"${numbers[i].name}" maksimum ${numbers[i].maxScore} (${item} ini /${c.maxScore})` };
      sources.set(numbers[i], { kind: "case", caseId: c.id, caseTitle: c.title });
    }
  } else if (numbers.length === 1) {
    mode = "total";
    const sum = items.every(c => c.maxScore != null) ? items.reduce((s, c) => s + c.maxScore!, 0) : null;
    if (numbers[0].maxScore != null && sum != null && numbers[0].maxScore < sum)
      return { ok: false, reason: `"${numbers[0].name}" maksimum ${numbers[0].maxScore} (jumlah ${item} /${sum})` };
    sources.set(numbers[0], { kind: "total" });
  } else {
    const unnamed = numbers.find((_, i) => matches[i].length !== 1);
    return {
      ok: false,
      reason: unnamed
        ? `${numbers.length} kriteria skor, tetapi "${unnamed.name}" tidak menamakan tepat satu ${item}`
        : `${numbers.length} kriteria skor untuk ${items.length} ${item}`,
    };
  }
  if (times[0]) sources.set(times[0], { kind: "time" });
  return { ok: true, mode, criteria: sorted.map(c => ({ ...c, source: sources.get(c)! })) };
}

export function criterionSourceLabel(s: CriterionSource, labels: SourceLabels): string {
  return s.kind === "case" ? `skor ${labels.item} "${s.caseTitle}"`
    : s.kind === "total" ? `jumlah skor semua ${labels.item}` : "jumlah masa larian";
}

export type TemplateDraft = {
  name: string; code: string; description: string;
  criterions: { name: string; type: "NUMBER" | "TIME"; minScore: number | null; maxScore: number | null; maxTime: number | null }[];
};

/** A template code: PREFIX-<competition code>, letters, digits and hyphens. */
export const templateCode = (prefix: string, competitionCode: string) =>
  `${prefix}-${competitionCode.toUpperCase().replace(/[^A-Z0-9]+/g, "-").replace(/^-|-$/g, "")}`;

/**
 * The default template for these items: a score per item (named after it, so
 * the mapping finds it), plus one TIME criterion. The TIME criterion has no
 * maxScore, so it only breaks ties on the total score.
 */
export function defaultDraft(opts: {
  name: string; code: string; description: string; items: ScoreItem[]; maxTimePerItem: number;
}): TemplateDraft {
  return {
    name: opts.name, code: opts.code, description: opts.description,
    criterions: [
      ...opts.items.map(c => ({ name: `Skor: ${c.title}`, type: "NUMBER" as const, minScore: 0, maxScore: c.maxScore, maxTime: null })),
      { name: "Masa Rasmi", type: "TIME" as const, minScore: null, maxScore: null, maxTime: opts.maxTimePerItem * opts.items.length },
    ],
  };
}

/** A draft's criteria in the shape scoreTemplateMapping takes. */
export const draftCriteria = (d: TemplateDraft): ScoreTemplateCriterion[] =>
  d.criterions.map((c, i) => ({ ...c, order: i }));
