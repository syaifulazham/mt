-- Free-text survey answers (question type TEXT). Hand-scoped: one nullable
-- column on survey_answers; existing rows are untouched.
ALTER TABLE "survey_answers" ADD COLUMN "text" TEXT;
