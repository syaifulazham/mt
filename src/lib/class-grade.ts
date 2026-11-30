import { withSharedRanks, type SharedRankMode } from "@/lib/sharedRank";

/**
 * Class grade (Darjah / Tingkatan), normalised from a participant's eduLevel
 * and free-text classGrade into a sortable key and a label. Free text (Belia)
 * is bucketed for grouping.
 */
export function gradeOf(eduLevel: string, raw: string | null): { key: string; label: string } {
  const g = (raw ?? "").trim();
  const digit = g.match(/\d/)?.[0];
  if (eduLevel === "KINDERGARTEN") {
    const age = g.match(/[56]/)?.[0];
    return age ? { key: `0-${age}`, label: `Prasekolah ${age} tahun` } : { key: "0-9", label: "Prasekolah" };
  }
  if (eduLevel === "PRIMARY")
    return digit ? { key: `1-${digit}`, label: `Darjah ${digit}` } : { key: "1-9", label: "Darjah (tidak dinyatakan)" };
  if (eduLevel === "SECONDARY")
    return digit ? { key: `2-${digit}`, label: `Tingkatan ${digit}` } : { key: "2-9", label: "Tingkatan (tidak dinyatakan)" };
  const s = g.toLowerCase();
  if (/ting(katan)?\s*6|^t6$|6\s*atas/.test(s)) return { key: "3-1", label: "Tingkatan 6" };
  if (/matrik/.test(s)) return { key: "3-2", label: "Matrikulasi" };
  if (/dip|siploma|dvm/.test(s)) return { key: "3-3", label: "Diploma / DVM" };
  if (/sem|tahun|year|^\d$/.test(s)) return { key: "3-4", label: "IPT (tahun / semester)" };
  if (!s) return { key: "3-9", label: "Tidak dinyatakan" };
  return { key: "3-8", label: "Lain-lain" };
}

/**
 * What a certificate prints for `class_grade`: "Darjah 5", "Tingkatan 1",
 * "Prasekolah 6 tahun"; Belia keep what they typed. Empty when unknown.
 */
export function gradePrintLabel(eduLevel: string | null | undefined, raw: string | null | undefined): string | null {
  if (!eduLevel) return raw?.trim() || null;
  if (eduLevel === "YOUTH") return raw?.trim() || null;
  const g = gradeOf(eduLevel, raw ?? null);
  return g.key.endsWith("-9") ? null : g.label;
}

export type ClassGrade = { key: string; label: string };

/** Teams with no known grade sort last under this. */
export const UNKNOWN_GRADE: ClassGrade = { key: "9-9", label: "Tidak dinyatakan" };

/** A team's grade for ranking by class grade: its highest member's. */
export function highestGrade(grades: (ClassGrade | undefined)[]): ClassGrade {
  return grades.filter((g): g is ClassGrade => !!g).sort((a, b) => b.key.localeCompare(a.key))[0] ?? UNKNOWN_GRADE;
}

/**
 * Split an already-sorted ranking into class-grade groups (lowest grade
 * first), each re-ranked from 1 with the event's shared-rank rule — and, with
 * `byState`, one group per state × grade.
 */
export function groupByGrade<T extends { grade?: ClassGrade | null; stateId?: string | null; stateName?: string | null }>(
  sorted: T[], compare: (a: T, b: T) => number, mode: SharedRankMode, byState = false,
): { key: string; label: string; grade: ClassGrade; stateId: string | null; stateName: string | null; rows: (T & { rank: number })[] }[] {
  const groups = new Map<string, { grade: ClassGrade; stateId: string | null; stateName: string | null; list: T[] }>();
  for (const e of sorted) {
    const grade = e.grade ?? UNKNOWN_GRADE;
    const stateId = byState ? e.stateId ?? null : null;
    const key = `${byState ? stateId ?? "~" : ""}|${grade.key}`;
    const g = groups.get(key) ?? { grade, stateId, stateName: byState ? e.stateName ?? "Tiada negeri" : null, list: [] };
    g.list.push(e);
    groups.set(key, g);
  }
  return [...groups.entries()]
    .sort(([, a], [, b]) => (byState ? (a.stateName ?? "~").localeCompare(b.stateName ?? "~") : 0) || a.grade.key.localeCompare(b.grade.key))
    .map(([key, g]) => ({
      key, grade: g.grade, stateId: g.stateId, stateName: g.stateName,
      label: g.stateName ? `${g.stateName} · ${g.grade.label}` : g.grade.label,
      rows: withSharedRanks(g.list, compare, mode),
    }));
}
