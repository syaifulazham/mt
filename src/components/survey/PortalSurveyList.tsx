import Link from "next/link";
import { CheckCircle2, ClipboardList, Vote } from "lucide-react";
import type { PortalSurvey } from "@/lib/survey/respond";
import { SURVEY_TEXT, type SurveyLang } from "@/lib/survey/shared";

const day = (iso: string, lang: SurveyLang) =>
  new Date(iso).toLocaleString(lang === "ms" ? "ms-MY" : "en-MY", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kuala_Lumpur" });

/** The portal's Surveys page: open surveys first, then answered ones. */
export function PortalSurveyList({ surveys, base, lang }: { surveys: PortalSurvey[]; base: string; lang: SurveyLang }) {
  const t = SURVEY_TEXT[lang];
  const sorted = [...surveys].sort((a, b) => Number(a.responded) - Number(b.responded));
  return (
    <div className="max-w-3xl space-y-5">
      <div>
        <h1 className="text-xl font-bold dark:text-zinc-100">{t.surveys}</h1>
        <p className="text-sm text-zinc-500 dark:text-zinc-400">{t.intro}</p>
      </div>
      {sorted.length === 0 && (
        <div className="flex flex-col items-center gap-3 rounded-2xl border border-zinc-200 bg-white p-10 text-center dark:border-zinc-800 dark:bg-zinc-900">
          <ClipboardList className="h-9 w-9 text-zinc-300 dark:text-zinc-600" strokeWidth={1.5} />
          <p className="text-sm text-zinc-500 dark:text-zinc-400">{t.none}</p>
        </div>
      )}
      <ul className="space-y-3">
        {sorted.map((s) => {
          const Icon = s.type === "POLL" ? Vote : ClipboardList;
          return (
            <li key={s.id}>
              <Link href={`${base}/${s.id}`}
                className="flex items-start gap-4 rounded-xl border border-zinc-200 bg-white p-4 transition-colors hover:border-violet-300 dark:border-zinc-800 dark:bg-zinc-900 dark:hover:border-violet-700">
                <span className="rounded-lg bg-violet-50 p-2.5 text-violet-600 dark:bg-violet-950/40 dark:text-violet-300"><Icon className="h-5 w-5" /></span>
                <span className="min-w-0 flex-1">
                  <span className="block font-semibold text-zinc-900 dark:text-zinc-100">{s.title}</span>
                  <span className="mt-0.5 block text-xs text-zinc-500 dark:text-zinc-400">
                    {s.type === "POLL" ? t.poll : t.survey} · {s.questions} {t.questions}
                    {s.closesAt && s.open && ` · ${t.closes} ${day(s.closesAt, lang)}`}
                  </span>
                </span>
                {s.responded
                  ? <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-600"><CheckCircle2 className="h-4 w-4" />{t.done}</span>
                  : <span className="rounded-lg bg-violet-600 px-3 py-1.5 text-xs font-semibold text-white">{t.answer}</span>}
              </Link>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** Dashboard notice; renders nothing when no survey is waiting. */
export function SurveyBanner({ surveys, base, lang }: { surveys: PortalSurvey[]; base: string; lang: SurveyLang }) {
  const t = SURVEY_TEXT[lang];
  const open = surveys.filter((s) => s.open && !s.responded);
  if (!open.length) return null;
  return (
    <Link href={open.length === 1 ? `${base}/${open[0].id}` : base}
      className="flex items-center gap-3 rounded-xl border border-violet-200 bg-violet-50 px-4 py-3 text-sm text-violet-900 hover:bg-violet-100 dark:border-violet-900 dark:bg-violet-950/30 dark:text-violet-200">
      <ClipboardList className="h-5 w-5 shrink-0" />
      <span className="min-w-0 flex-1">
        <span className="font-semibold">{open.length === 1 ? t.bannerOne : t.bannerMany.replace("{n}", String(open.length))}</span>
        {open.length === 1 && <span className="block truncate text-xs opacity-80">{open[0].title}</span>}
      </span>
      <span className="text-xs font-semibold">{t.answer} →</span>
    </Link>
  );
}
