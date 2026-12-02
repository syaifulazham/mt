// Survey definitions and validation shared by the server and the browser.
// No database imports here.

export const QUESTION_TYPES = ["BINARY", "SINGLE", "DROPDOWN", "MULTIPLE", "NUMBER", "SLIDER", "TEXT"] as const;
export type QuestionType = (typeof QUESTION_TYPES)[number];
export type SurveyType = "SURVEY" | "POLL";
export type SurveyStatus = "DRAFT" | "PUBLISHED" | "CLOSED";
export type RecipientType = "MANAGER" | "PARTICIPANT";
export type SurveyChannel = "EMAIL" | "MANAGER_PORTAL" | "PARTICIPANT_PORTAL";

export const QUESTION_TYPE_LABEL: Record<QuestionType, string> = {
  BINARY:   "Binary (two options)",
  SINGLE:   "Single selection",
  DROPDOWN: "Dropdown",
  MULTIPLE: "Multiple selections",
  NUMBER:   "Number",
  SLIDER:   "Sliding number",
  TEXT:     "Free text",
};

/** Longest free-text answer accepted. */
export const TEXT_MAX = 2000;
export const CHANNEL_LABEL: Record<SurveyChannel, string> = {
  EMAIL: "Email", MANAGER_PORTAL: "Manager portal", PARTICIPANT_PORTAL: "Participant portal",
};

/** Types answered by picking options (DROPDOWN is a single selection shown as a list). */
export const isOptionType = (t: string) => t === "BINARY" || t === "SINGLE" || t === "DROPDOWN" || t === "MULTIPLE";
export const isNumberType = (t: string) => t === "NUMBER" || t === "SLIDER";

/** Most values a SLIDER may show as toggle buttons. */
export const MAX_SLIDER_BUTTONS = 21;
/** Every value on a slider's step grid, min first (capped well above MAX_SLIDER_BUTTONS). */
export function sliderValues(min: number, max: number, step: number): number[] {
  if (!(step > 0) || max < min) return [];
  const n = Math.min(Math.floor((max - min) / step + 1e-9), 1000);
  return Array.from({ length: n + 1 }, (_, i) => Number((min + i * step).toFixed(6)));
}

export type OptionDef = { id: string; label: string; weight: number | null };
export type QuestionDef = {
  id: string;
  type: QuestionType;
  text: string;
  helpText: string | null;
  required: boolean;
  weighted: boolean;
  minSelect: number | null;
  maxSelect: number | null;
  minValue: number | null;
  maxValue: number | null;
  step: number | null;
  minLabel: string | null;
  maxLabel: string | null;
  /** SLIDER only: answer with a row of toggle buttons, one per value, instead of a slider. */
  sliderButtons: boolean;
  options: OptionDef[];
};

/** Everything the composer edits. */
export type SurveyInput = {
  title: string;
  description: string | null;
  type: SurveyType;
  anonymous: boolean;
  channelEmail: boolean;
  channelManager: boolean;
  channelParticipant: boolean;
  /** Answer before the next certificate download, per portal. */
  managerCertGate: boolean;
  participantCertGate: boolean;
  stateIds: string[];
  eventIds: string[];
  closesAt: string | null; // ISO
  questions: QuestionDef[];
};

// ── Parsing a save request ───────────────────────────────────────────────────
// Lenient on completeness (drafts may be half-written), strict on shape.

export const MAX_QUESTIONS = 100;
const MAX_OPTIONS = 50;

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj | null => (v && typeof v === "object" && !Array.isArray(v) ? (v as Obj) : null);
const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const strOrNull = (v: unknown, max: number) => str(v, max) || null;
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && Math.abs(v) <= 1e12 ? v : null);
const int = (v: unknown) => { const n = num(v); return n === null ? null : Math.max(0, Math.round(n)); };
const ids = (v: unknown) =>
  Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === "string" && x.length > 0 && x.length < 64))].slice(0, 500) : [];

export function parseSurveyInput(body: unknown): { data: SurveyInput } | { error: string } {
  const b = obj(body);
  if (!b) return { error: "Invalid request." };
  const title = str(b.title, 200);
  if (!title) return { error: "Title is required." };
  if (!Array.isArray(b.questions)) return { error: "Questions are missing." };
  if (b.questions.length > MAX_QUESTIONS) return { error: `At most ${MAX_QUESTIONS} questions.` };

  let closesAt: string | null = null;
  if (typeof b.closesAt === "string" && b.closesAt) {
    const d = new Date(b.closesAt);
    if (Number.isNaN(d.getTime())) return { error: "Closing date is invalid." };
    closesAt = d.toISOString();
  }

  const questions: QuestionDef[] = [];
  for (const raw of b.questions) {
    const q = obj(raw);
    if (!q || !QUESTION_TYPES.includes(q.type as QuestionType)) return { error: "Unknown question type." };
    const type = q.type as QuestionType;
    const choice = isOptionType(type);
    const weighted = choice && q.weighted === true;
    const rawOptions = choice && Array.isArray(q.options) ? q.options : [];
    if (rawOptions.length > MAX_OPTIONS) return { error: `At most ${MAX_OPTIONS} options per question.` };
    const options: OptionDef[] = [];
    for (const r of rawOptions) {
      const o = obj(r);
      if (!o) return { error: "Invalid option." };
      options.push({ id: str(o.id, 64), label: str(o.label, 300), weight: weighted ? num(o.weight) : null });
    }
    questions.push({
      id: str(q.id, 64),
      type,
      text: str(q.text, 1000),
      helpText: strOrNull(q.helpText, 1000),
      required: q.required !== false,
      weighted,
      minSelect: type === "MULTIPLE" ? int(q.minSelect) : null,
      maxSelect: type === "MULTIPLE" ? int(q.maxSelect) : null,
      minValue: isNumberType(type) ? num(q.minValue) : null,
      maxValue: isNumberType(type) ? num(q.maxValue) : null,
      step: isNumberType(type) ? num(q.step) : null,
      minLabel: type === "SLIDER" ? strOrNull(q.minLabel, 100) : null,
      maxLabel: type === "SLIDER" ? strOrNull(q.maxLabel, 100) : null,
      sliderButtons: type === "SLIDER" && q.sliderButtons === true,
      options,
    });
  }

  return {
    data: {
      title,
      description: strOrNull(b.description, 5000),
      type: b.type === "POLL" ? "POLL" : "SURVEY",
      anonymous: b.anonymous === true,
      channelEmail: b.channelEmail === true,
      channelManager: b.channelManager === true,
      channelParticipant: b.channelParticipant === true,
      // A gate only means something on a portal channel that is on.
      managerCertGate: b.channelManager === true && b.managerCertGate === true,
      participantCertGate: b.channelParticipant === true && b.participantCertGate === true,
      stateIds: ids(b.stateIds),
      eventIds: ids(b.eventIds),
      closesAt,
      questions,
    },
  };
}

/** What still blocks publishing. Also applied to every save of a published survey. */
export function publishProblems(s: SurveyInput): string[] {
  const out: string[] = [];
  if (!s.title.trim()) out.push("Title is required.");
  if (!s.channelEmail && !s.channelManager && !s.channelParticipant) out.push("Choose at least one distribution channel.");
  if (s.questions.length === 0) out.push("Add at least one question.");
  s.questions.forEach((q, i) => {
    const at = `Question ${i + 1}`;
    if (!q.text.trim()) out.push(`${at}: the question text is empty.`);
    if (isOptionType(q.type)) {
      if (q.type === "BINARY" ? q.options.length !== 2 : q.options.length < 2)
        out.push(`${at}: needs ${q.type === "BINARY" ? "exactly" : "at least"} two options.`);
      if (q.options.some((o) => !o.label.trim())) out.push(`${at}: an option has no label.`);
      const labels = q.options.map((o) => o.label.trim().toLowerCase());
      if (labels.every(Boolean) && new Set(labels).size !== labels.length) out.push(`${at}: two options have the same label.`);
      if (q.weighted && q.options.some((o) => o.weight === null)) out.push(`${at}: every option needs a weight.`);
      if (q.type === "MULTIPLE") {
        const n = q.options.length;
        if ((q.minSelect ?? 0) > n || (q.maxSelect ?? n) > n) out.push(`${at}: the selection limits exceed the number of options.`);
        if (q.maxSelect === 0) out.push(`${at}: the maximum selections must be at least 1.`);
        if (q.minSelect !== null && q.maxSelect !== null && q.minSelect > q.maxSelect)
          out.push(`${at}: the minimum selections exceed the maximum.`);
      }
    } else if (q.type === "NUMBER") {
      if (q.minValue !== null && q.maxValue !== null && q.minValue > q.maxValue) out.push(`${at}: minimum is above maximum.`);
    } else if (q.type === "SLIDER") {
      if (q.minValue === null || q.maxValue === null || q.minValue >= q.maxValue)
        out.push(`${at}: the slider needs a minimum below its maximum.`);
      else if (q.step === null || q.step <= 0 || q.step > q.maxValue - q.minValue)
        out.push(`${at}: the slider step must be above 0 and within its range.`);
      else if ((q.maxValue - q.minValue) / q.step > 10_000) out.push(`${at}: the slider step is too small for its range.`);
      else if (q.sliderButtons && sliderValues(q.minValue, q.maxValue, q.step).length > MAX_SLIDER_BUTTONS)
        out.push(`${at}: toggle buttons allow at most ${MAX_SLIDER_BUTTONS} values; use a larger step or the slider.`);
    }
  });
  return out;
}

/**
 * Once answers exist only wording may change. Returns why an edit would break
 * collected answers, or null when it is wording-only.
 */
export function structuralChange(before: SurveyInput, after: SurveyInput): string | null {
  if (before.anonymous !== after.anonymous) return "The anonymous setting is locked once responses exist.";
  if (before.type !== after.type) return "The survey type is locked once responses exist.";
  if (before.questions.length !== after.questions.length) return "Questions cannot be added or removed once responses exist.";
  for (let i = 0; i < before.questions.length; i++) {
    const a = before.questions[i], b = after.questions[i];
    if (a.id !== b.id) return "Questions cannot be replaced or reordered once responses exist.";
    const rules = (q: QuestionDef) =>
      JSON.stringify([q.type, q.required, q.weighted, q.minSelect, q.maxSelect, q.minValue, q.maxValue, q.step]);
    if (rules(a) !== rules(b)) return `Question ${i + 1}: only the wording can change once responses exist.`;
    const opts = (q: QuestionDef) => JSON.stringify(q.options.map((o) => [o.id, o.weight]));
    if (opts(a) !== opts(b)) return `Question ${i + 1}: options and weights are locked once responses exist (labels may be corrected).`;
  }
  return null;
}

// ── Answers ──────────────────────────────────────────────────────────────────

/** questionId → option ids (option types) or a number. */
/** questionId → option ids (option types), a number, or text (TEXT). */
export type AnswerMap = Record<string, string[] | number | string>;
export type CleanAnswer = { questionId: string; number: number | null; text: string | null; optionIds: string[] };
export type AnswerErrorCode =
  | "REQUIRED" | "ONE_OPTION" | "MIN_SELECT" | "MAX_SELECT" | "NOT_NUMBER" | "WHOLE" | "RANGE" | "STEP" | "TOO_LONG" | "STALE";
export type AnswerError = { questionId: string | null; code: AnswerErrorCode; n?: number };

/** Validate a submission against the definition. Unanswered optional questions are left out. */
export function validateAnswers(questions: QuestionDef[], input: unknown): { answers: CleanAnswer[]; errors: AnswerError[] } {
  const map = obj(input) ?? {};
  const answers: CleanAnswer[] = [];
  const errors: AnswerError[] = [];
  const known = new Set(questions.map((q) => q.id));
  if (Object.keys(map).some((k) => !known.has(k))) errors.push({ questionId: null, code: "STALE" });

  for (const q of questions) {
    const fail = (code: AnswerErrorCode, n?: number) => { errors.push({ questionId: q.id, code, n }); };
    const v = Object.hasOwn(map, q.id) ? map[q.id] : undefined;
    const empty = v === undefined || v === null || (typeof v === "string" && !v.trim()) || (Array.isArray(v) && v.length === 0);
    if (empty) { if (q.required) fail("REQUIRED"); continue; }

    if (isOptionType(q.type)) {
      if (!Array.isArray(v)) { fail("STALE"); continue; }
      const chosen = [...new Set(v as unknown[])];
      if (chosen.some((id) => !q.options.some((o) => o.id === id))) { fail("STALE"); continue; }
      if (q.type !== "MULTIPLE" && chosen.length !== 1) { fail("ONE_OPTION"); continue; }
      if (q.type === "MULTIPLE" && q.minSelect && chosen.length < q.minSelect) { fail("MIN_SELECT", q.minSelect); continue; }
      if (q.type === "MULTIPLE" && q.maxSelect && chosen.length > q.maxSelect) { fail("MAX_SELECT", q.maxSelect); continue; }
      answers.push({ questionId: q.id, number: null, text: null, optionIds: chosen as string[] });
      continue;
    }

    if (q.type === "TEXT") {
      if (typeof v !== "string") { fail("STALE"); continue; }
      const text = v.trim().replace(/\r\n?/g, "\n");
      if (text.length > TEXT_MAX) { fail("TOO_LONG", TEXT_MAX); continue; }
      answers.push({ questionId: q.id, number: null, text, optionIds: [] });
      continue;
    }

    if (typeof v !== "number" || !Number.isFinite(v)) { fail("NOT_NUMBER"); continue; }
    if ((q.minValue !== null && v < q.minValue) || (q.maxValue !== null && v > q.maxValue) || Math.abs(v) > 1e12) { fail("RANGE"); continue; }
    if (q.type === "NUMBER" && q.step === 1 && !Number.isInteger(v)) { fail("WHOLE"); continue; }
    if (q.type === "SLIDER" && q.step && q.minValue !== null) {
      const k = (v - q.minValue) / q.step;
      if (Math.abs(k - Math.round(k)) > 1e-6) { fail("STEP"); continue; }
    }
    answers.push({ questionId: q.id, number: v, text: null, optionIds: [] });
  }
  return { answers, errors };
}

// ── Respondent-side wording (portals and the emailed page) ──────────────────

export type SurveyLang = "ms" | "en";

export const SURVEY_TEXT = {
  ms: {
    surveys: "Kaji Selidik", intro: "Kaji selidik dan undian daripada penganjur Techlympics.",
    survey: "Kaji selidik", poll: "Undian", open: "Belum dijawab", done: "Telah dijawab", closed: "Ditutup",
    none: "Tiada kaji selidik buat masa ini.", answer: "Jawab", view: "Lihat", closes: "Tutup", questions: "soalan", back: "Kembali",
    anonymous: "Jawapan anda tanpa nama. Penganjur tidak dapat melihat siapa yang memberi setiap jawapan.",
    named: "Jawapan anda direkodkan bersama nama anda dan boleh dilihat oleh penganjur.",
    required: "wajib", choose: "Pilih satu", pick: "— Pilih —", chars: "aksara", chooseMany: "Boleh pilih lebih daripada satu",
    submit: "Hantar jawapan", submitting: "Menghantar…",
    confirm: "Anda hanya boleh menjawab sekali. Jawapan tidak boleh diubah selepas dihantar.",
    thanks: "Terima kasih", thanksText: "Jawapan anda telah direkodkan.", already: "Anda telah menjawab kaji selidik ini.",
    closedText: "Kaji selidik ini tidak lagi menerima jawapan.", invalid: "Pautan ini tidak sah atau kaji selidik tidak lagi tersedia.",
    results: "Keputusan setakat ini", responses: "jawapan", average: "Purata", notSet: "Gerakkan untuk memilih", clear: "Kosongkan",
    failed: "Gagal menghantar. Sila cuba lagi.", fix: "Sila semak soalan yang ditanda.", hello: "Untuk", lang: "English",
    certGate: "Sila jawab kaji selidik ini sebelum memuat turun sijil.", continueCert: "Teruskan ke sijil",
    bannerOne: "1 kaji selidik menunggu jawapan anda", bannerMany: "{n} kaji selidik menunggu jawapan anda",
    err: {
      REQUIRED: "Soalan ini wajib dijawab.", ONE_OPTION: "Pilih satu jawapan.", MIN_SELECT: "Pilih sekurang-kurangnya {n}.",
      MAX_SELECT: "Pilih tidak lebih daripada {n}.", NOT_NUMBER: "Masukkan nombor.", WHOLE: "Masukkan nombor bulat.",
      RANGE: "Nombor di luar julat yang dibenarkan.", STEP: "Nilai tidak sah.", TOO_LONG: "Jawapan melebihi {n} aksara.",
      STALE: "Kaji selidik ini telah dikemas kini. Muat semula halaman dan jawab semula.",
    },
  },
  en: {
    surveys: "Surveys", intro: "Surveys and polls from the Techlympics organizer.",
    survey: "Survey", poll: "Poll", open: "Not answered", done: "Answered", closed: "Closed",
    none: "There are no surveys right now.", answer: "Answer", view: "View", closes: "Closes", questions: "questions", back: "Back",
    anonymous: "Your answers are anonymous. The organizer cannot see who gave which answer.",
    named: "Your answers are recorded with your name and can be seen by the organizer.",
    required: "required", choose: "Choose one", pick: "— Choose —", chars: "characters", chooseMany: "Choose any that apply",
    submit: "Submit answers", submitting: "Submitting…",
    confirm: "You can answer once. Answers cannot be changed after you submit.",
    thanks: "Thank you", thanksText: "Your answers have been recorded.", already: "You have already answered this survey.",
    closedText: "This survey is no longer accepting answers.", invalid: "This link is invalid or the survey is no longer available.",
    results: "Results so far", responses: "responses", average: "Average", notSet: "Move to choose", clear: "Clear",
    failed: "Could not submit. Please try again.", fix: "Please check the marked questions.", hello: "For", lang: "Bahasa Melayu",
    certGate: "Please answer this survey before downloading certificates.", continueCert: "Continue to certificates",
    bannerOne: "1 survey is waiting for your answer", bannerMany: "{n} surveys are waiting for your answer",
    err: {
      REQUIRED: "This question is required.", ONE_OPTION: "Choose one answer.", MIN_SELECT: "Choose at least {n}.",
      MAX_SELECT: "Choose no more than {n}.", NOT_NUMBER: "Enter a number.", WHOLE: "Enter a whole number.",
      RANGE: "The number is outside the allowed range.", STEP: "Invalid value.", TOO_LONG: "The answer is longer than {n} characters.",
      STALE: "This survey has been updated. Reload the page and answer again.",
    },
  },
} as const;

/** What a respondent's browser receives. Weights are never included. */
export type PublicQuestion = Omit<QuestionDef, "weighted" | "options"> & { options: { id: string; label: string }[] };
export type PollTotals = {
  responses: number;
  questions: Record<string, { options?: Record<string, number>; answered: number; avg?: number | null }>; // TEXT: answered only, never the texts
};
export type RespondentView = {
  id: string;
  title: string;
  description: string | null;
  type: SurveyType;
  anonymous: boolean;
  closesAt: string | null;
  open: boolean;
  responded: boolean;
  questions: PublicQuestion[];
  totals: PollTotals | null; // polls only, once answered
};
