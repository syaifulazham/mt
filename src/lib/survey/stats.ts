import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { isNumberType, isOptionType, type PollTotals, type QuestionDef, type RecipientType, type SurveyChannel } from "./shared";

export type ResponseFilter = { respondentType?: RecipientType | null; channel?: SurveyChannel | null };

const filterSql = (surveyId: string, f: ResponseFilter = {}) => Prisma.sql`
  r."surveyId" = ${surveyId}
  ${f.respondentType ? Prisma.sql`AND r."respondentType" = ${f.respondentType}` : Prisma.empty}
  ${f.channel ? Prisma.sql`AND r.channel = ${f.channel}` : Prisma.empty}`;

const optionCounts = (surveyId: string, f?: ResponseFilter) => db.$queryRaw<{ optionId: string; n: number }[]>`
  SELECT ao."optionId", count(*)::int AS n FROM survey_answer_options ao
  JOIN survey_responses r ON r.id = ao."responseId" WHERE ${filterSql(surveyId, f)} GROUP BY 1`;

const answeredCounts = (surveyId: string, f?: ResponseFilter) => db.$queryRaw<{ questionId: string; n: number }[]>`
  SELECT a."questionId", count(*)::int AS n FROM survey_answers a
  JOIN survey_responses r ON r.id = a."responseId" WHERE ${filterSql(surveyId, f)} GROUP BY 1`;

type NumRow = { questionId: string; n: number; avg: number; median: number; min: number; max: number };
const numberStats = (surveyId: string, f?: ResponseFilter) => db.$queryRaw<NumRow[]>`
  SELECT a."questionId", count(*)::int AS n, avg(a.number)::float8 AS avg,
         percentile_cont(0.5) WITHIN GROUP (ORDER BY a.number)::float8 AS median,
         min(a.number)::float8 AS min, max(a.number)::float8 AS max
  FROM survey_answers a JOIN survey_responses r ON r.id = a."responseId"
  WHERE ${filterSql(surveyId, f)} AND a.number IS NOT NULL GROUP BY 1`;

const LATEST_TEXTS = 10;

/** The latest free-text answers of each TEXT question (the rest are in Individual responses and the CSV). */
const latestTexts = (surveyId: string, f?: ResponseFilter) => db.$queryRaw<{ questionId: string; text: string }[]>`
  SELECT "questionId", text FROM (
    SELECT a."questionId", a.text,
           row_number() OVER (PARTITION BY a."questionId" ORDER BY r."submittedAt" DESC, r.id) AS k
    FROM survey_answers a JOIN survey_responses r ON r.id = a."responseId"
    WHERE ${filterSql(surveyId, f)} AND a.text IS NOT NULL) t
  WHERE k <= ${LATEST_TEXTS}::int ORDER BY "questionId", k`;

const BUCKETS = 10;

/** Up to ten equal buckets over each question's answered range. */
const histogram = (surveyId: string, f?: ResponseFilter) => db.$queryRaw<{ questionId: string; bucket: number; n: number }[]>`
  WITH v AS (
    SELECT a."questionId", a.number FROM survey_answers a JOIN survey_responses r ON r.id = a."responseId"
    WHERE ${filterSql(surveyId, f)} AND a.number IS NOT NULL),
  b AS (SELECT "questionId", min(number) AS lo, max(number) AS hi FROM v GROUP BY 1)
  SELECT v."questionId",
         CASE WHEN b.hi = b.lo THEN 0 ELSE least(${BUCKETS - 1}::int, floor((v.number - b.lo) / (b.hi - b.lo) * ${BUCKETS}::int))::int END AS bucket,
         count(*)::int AS n
  FROM v JOIN b USING ("questionId") GROUP BY 1, 2`;

export type QuestionStats = {
  questionId: string;
  answered: number;
  options: { id: string; label: string; weight: number | null; count: number; percent: number }[];
  /**
   * Weighted average. One-choice questions: the mean weight of the chosen option.
   * Multiple selections: the mean, per respondent, of the sum of their chosen weights.
   */
  weightedAvg: number | null;
  maxWeight: number | null;
  number: { avg: number; median: number; min: number; max: number; buckets: { from: number; to: number; count: number }[] } | null;
  /** TEXT: the latest answers, newest first. */
  texts: string[];
};

export async function questionStats(surveyId: string, questions: QuestionDef[], f?: ResponseFilter): Promise<QuestionStats[]> {
  const hasText = questions.some((q) => q.type === "TEXT");
  const [opts, answered, nums, hist, texts] = await Promise.all([
    optionCounts(surveyId, f), answeredCounts(surveyId, f), numberStats(surveyId, f), histogram(surveyId, f),
    hasText ? latestTexts(surveyId, f) : Promise.resolve([]),
  ]);
  const optN = new Map(opts.map((o) => [o.optionId, o.n]));
  const ansN = new Map(answered.map((a) => [a.questionId, a.n]));
  const numBy = new Map(nums.map((n) => [n.questionId, n]));
  return questions.map((q) => {
    const n = ansN.get(q.id) ?? 0;
    const options = q.options.map((o) => {
      const count = optN.get(o.id) ?? 0;
      return { id: o.id, label: o.label, weight: o.weight, count, percent: n ? (count / n) * 100 : 0 };
    });
    const weights = options.map((o) => o.weight ?? 0);
    const num = numBy.get(q.id);
    const width = num ? (num.max - num.min) / BUCKETS : 0;
    return {
      questionId: q.id,
      answered: n,
      options,
      weightedAvg: q.weighted && n ? options.reduce((sum, o) => sum + (o.weight ?? 0) * o.count, 0) / n : null,
      maxWeight: !q.weighted || !weights.length ? null
        : q.type === "MULTIPLE"
          ? weights.filter((w) => w > 0).sort((a, b) => b - a).slice(0, q.maxSelect ?? weights.length).reduce((a, b) => a + b, 0)
          : Math.max(...weights),
      texts: texts.filter((t) => t.questionId === q.id).map((t) => t.text),
      number: isNumberType(q.type) && num
        ? {
            avg: num.avg, median: num.median, min: num.min, max: num.max,
            buckets: Array.from({ length: width ? BUCKETS : 1 }, (_, i) => ({
              from: num.min + i * width, to: num.min + (i + 1) * width,
              count: hist.find((h) => h.questionId === q.id && h.bucket === i)?.n ?? 0,
            })),
          }
        : null,
    };
  });
}

/** Totals shown to poll respondents after they answer: counts and averages only. */
export async function pollTotals(surveyId: string): Promise<PollTotals> {
  const [responses, opts, answered, nums, questions] = await Promise.all([
    db.surveyResponse.count({ where: { surveyId } }),
    optionCounts(surveyId), answeredCounts(surveyId), numberStats(surveyId),
    db.surveyQuestion.findMany({ where: { surveyId }, select: { id: true, type: true, options: { select: { id: true } } } }),
  ]);
  const optN = new Map(opts.map((o) => [o.optionId, o.n]));
  return {
    responses,
    questions: Object.fromEntries(questions.map((q) => [q.id, {
      answered: answered.find((a) => a.questionId === q.id)?.n ?? 0,
      ...(isOptionType(q.type)
        ? { options: Object.fromEntries(q.options.map((o) => [o.id, optN.get(o.id) ?? 0])) }
        : isNumberType(q.type) ? { avg: nums.find((n) => n.questionId === q.id)?.avg ?? null } : {}),
    }])),
  };
}

/** Responses by group and channel, unfiltered — the Feedback page's headline numbers. */
export async function responseBreakdown(surveyId: string) {
  return db.surveyResponse.groupBy({ by: ["respondentType", "channel"], where: { surveyId }, _count: { _all: true } });
}

export type EmailProgress = { queued: number; pending: number; sending: number; sent: number; failed: number; responded: number };

/** Email progress of a survey. `responded` counts emailed people who answered through any channel. */
export async function emailProgress(surveyId: string): Promise<EmailProgress> {
  const [row] = await db.$queryRaw<EmailProgress[]>`
    SELECT count(*)::int AS queued,
           count(*) FILTER (WHERE "emailStatus" = 'PENDING' AND NOT responded)::int AS pending,
           count(*) FILTER (WHERE "emailStatus" = 'SENDING')::int AS sending,
           count(*) FILTER (WHERE "emailStatus" = 'SENT')::int AS sent,
           count(*) FILTER (WHERE "emailStatus" = 'FAILED')::int AS failed,
           count(*) FILTER (WHERE responded)::int AS responded
    FROM survey_recipients WHERE "surveyId" = ${surveyId} AND "emailStatus" IS NOT NULL`;
  return row;
}
