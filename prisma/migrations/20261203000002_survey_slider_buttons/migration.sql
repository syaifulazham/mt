-- Survey: show a SLIDER question as a row of toggle buttons. Additive only.
ALTER TABLE "survey_questions" ADD COLUMN "sliderButtons" BOOLEAN NOT NULL DEFAULT false;
