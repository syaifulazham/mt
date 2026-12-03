import {
  criterionSourceLabel, defaultDraft, draftCriteria, scoreTemplateMapping, templateCode,
  type CriterionSource, type ScoreItem, type ScoreTemplateCriterion, type ScoreTemplateMapping,
  type SourceLabels, type TemplateDraft,
} from "@/lib/online-score-template";

/**
 * Eptim CSI's use of the shared online-results template rules
 * (src/lib/online-score-template.ts): the scored items are CSI cases.
 */

export const CSI_LABELS: SourceLabels = { short: "CSI", item: "kes" };

export type CsiCaseInfo = ScoreItem;
export type CsiTemplateCriterion = ScoreTemplateCriterion;
export type CsiCriterionSource = CriterionSource;
export type CsiTemplateMapping = ScoreTemplateMapping;
export type CsiTemplateDraft = TemplateDraft;

export const csiTemplateMapping = (criteria: CsiTemplateCriterion[], cases: CsiCaseInfo[]) =>
  scoreTemplateMapping(criteria, cases, CSI_LABELS);

export const csiSourceLabel = (s: CsiCriterionSource) => criterionSourceLabel(s, CSI_LABELS);

export const csiTemplateCode = (competitionCode: string) => templateCode("CSI", competitionCode);

/** The default template for these cases: a score per case, plus total time. */
export function csiDefaultDraft(opts: { competitionCode: string; competitionName: string; csiName: string | null; cases: CsiCaseInfo[] }): CsiTemplateDraft {
  const { cases } = opts;
  return defaultDraft({
    name: `Eptim CSI — ${opts.competitionName}`,
    code: csiTemplateCode(opts.competitionCode),
    description: `Keputusan Eptim CSI${opts.csiName ? ` (${opts.csiName})` : ""}: skor larian rasmi bagi ${cases.length > 1 ? "setiap kes" : "kes"} dan jumlah masa. Kedudukan: jumlah skor tertinggi, kemudian masa terpendek.`,
    items: cases,
    maxTimePerItem: 4 * 3600,
  });
}

export { draftCriteria };
