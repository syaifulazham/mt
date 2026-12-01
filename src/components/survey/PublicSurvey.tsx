"use client";

import { useState } from "react";
import { SURVEY_TEXT, type RespondentView, type SurveyLang } from "@/lib/survey/shared";
import { SurveyForm } from "./SurveyForm";

/** The emailed page: the form with a language switch (Malay first). */
export function PublicSurvey({ survey, name, token }: { survey: RespondentView | null; name: string | null; token: string }) {
  const [lang, setLang] = useState<SurveyLang>("ms");
  const t = SURVEY_TEXT[lang];
  return (
    <div className="min-h-screen bg-zinc-50">
      <header className="border-b bg-white">
        <div className="mx-auto flex max-w-2xl items-center justify-between px-4 py-3">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/logo-mt.svg" alt="Malaysia Techlympics" className="h-8 w-auto" />
          <button type="button" onClick={() => setLang(lang === "ms" ? "en" : "ms")} className="text-xs font-medium text-zinc-500 hover:text-zinc-900">
            {t.lang}
          </button>
        </div>
      </header>
      <main className="mx-auto max-w-2xl px-4 py-6">
        {name && survey && <p className="mb-4 text-xs text-zinc-500">{t.hello}: <b className="text-zinc-700">{name}</b></p>}
        {survey
          ? <SurveyForm survey={survey} endpoint={`/api/v2/survey/${token}`} lang={lang} />
          : <p className="rounded-xl border bg-white p-8 text-center text-sm text-zinc-600">{t.invalid}</p>}
      </main>
    </div>
  );
}
