-- Surveys and polls (src/lib/survey). Hand-scoped: only new survey_* objects.
-- Person, state and event ids are opaque (no foreign keys outside the module).
-- CreateTable
CREATE TABLE "surveys" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "type" TEXT NOT NULL DEFAULT 'SURVEY',
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "anonymous" BOOLEAN NOT NULL DEFAULT false,
    "channelEmail" BOOLEAN NOT NULL DEFAULT false,
    "channelManager" BOOLEAN NOT NULL DEFAULT false,
    "channelParticipant" BOOLEAN NOT NULL DEFAULT false,
    "stateIds" TEXT[],
    "eventIds" TEXT[],
    "emailSubject" TEXT,
    "emailMessage" TEXT,
    "closesAt" TIMESTAMP(3),
    "publishedAt" TIMESTAMP(3),
    "closedAt" TIMESTAMP(3),
    "createdById" TEXT NOT NULL,
    "createdByName" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "surveys_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "survey_questions" (
    "id" TEXT NOT NULL,
    "surveyId" TEXT NOT NULL,
    "sortOrder" INTEGER NOT NULL,
    "type" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "helpText" TEXT,
    "required" BOOLEAN NOT NULL DEFAULT true,
    "weighted" BOOLEAN NOT NULL DEFAULT false,
    "minSelect" INTEGER,
    "maxSelect" INTEGER,
    "minValue" DOUBLE PRECISION,
    "maxValue" DOUBLE PRECISION,
    "step" DOUBLE PRECISION,
    "minLabel" TEXT,
    "maxLabel" TEXT,

    CONSTRAINT "survey_questions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "survey_options" (
    "id" TEXT NOT NULL,
    "questionId" TEXT NOT NULL,
    "sortOrder" INTEGER NOT NULL,
    "label" TEXT NOT NULL,
    "weight" DOUBLE PRECISION,

    CONSTRAINT "survey_options_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "survey_recipients" (
    "id" TEXT NOT NULL,
    "surveyId" TEXT NOT NULL,
    "recipientType" TEXT NOT NULL,
    "recipientId" TEXT NOT NULL,
    "name" TEXT,
    "email" TEXT,
    "token" TEXT,
    "emailStatus" TEXT,
    "emailError" TEXT,
    "claimedAt" TIMESTAMP(3),
    "sentAt" TIMESTAMP(3),
    "responded" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "survey_recipients_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "survey_responses" (
    "id" TEXT NOT NULL,
    "surveyId" TEXT NOT NULL,
    "recipientId" TEXT,
    "respondentType" TEXT NOT NULL,
    "channel" TEXT NOT NULL,
    "submittedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "survey_responses_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "survey_answers" (
    "responseId" TEXT NOT NULL,
    "questionId" TEXT NOT NULL,
    "number" DOUBLE PRECISION,

    CONSTRAINT "survey_answers_pkey" PRIMARY KEY ("responseId","questionId")
);

-- CreateTable
CREATE TABLE "survey_answer_options" (
    "responseId" TEXT NOT NULL,
    "questionId" TEXT NOT NULL,
    "optionId" TEXT NOT NULL,

    CONSTRAINT "survey_answer_options_pkey" PRIMARY KEY ("responseId","questionId","optionId")
);

-- CreateIndex
CREATE INDEX "surveys_status_idx" ON "surveys"("status");

-- CreateIndex
CREATE INDEX "survey_questions_surveyId_sortOrder_idx" ON "survey_questions"("surveyId", "sortOrder");

-- CreateIndex
CREATE INDEX "survey_options_questionId_sortOrder_idx" ON "survey_options"("questionId", "sortOrder");

-- CreateIndex
CREATE UNIQUE INDEX "survey_recipients_token_key" ON "survey_recipients"("token");

-- CreateIndex
CREATE INDEX "survey_recipients_surveyId_emailStatus_idx" ON "survey_recipients"("surveyId", "emailStatus");

-- CreateIndex
CREATE INDEX "survey_recipients_recipientType_recipientId_idx" ON "survey_recipients"("recipientType", "recipientId");

-- CreateIndex
CREATE UNIQUE INDEX "survey_recipients_surveyId_recipientType_recipientId_key" ON "survey_recipients"("surveyId", "recipientType", "recipientId");

-- CreateIndex
CREATE UNIQUE INDEX "survey_recipients_surveyId_email_key" ON "survey_recipients"("surveyId", "email");

-- CreateIndex
CREATE UNIQUE INDEX "survey_responses_recipientId_key" ON "survey_responses"("recipientId");

-- CreateIndex
CREATE INDEX "survey_responses_surveyId_submittedAt_idx" ON "survey_responses"("surveyId", "submittedAt");

-- CreateIndex
CREATE INDEX "survey_answers_questionId_idx" ON "survey_answers"("questionId");

-- CreateIndex
CREATE INDEX "survey_answer_options_optionId_idx" ON "survey_answer_options"("optionId");

-- AddForeignKey
ALTER TABLE "survey_questions" ADD CONSTRAINT "survey_questions_surveyId_fkey" FOREIGN KEY ("surveyId") REFERENCES "surveys"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "survey_options" ADD CONSTRAINT "survey_options_questionId_fkey" FOREIGN KEY ("questionId") REFERENCES "survey_questions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "survey_recipients" ADD CONSTRAINT "survey_recipients_surveyId_fkey" FOREIGN KEY ("surveyId") REFERENCES "surveys"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "survey_responses" ADD CONSTRAINT "survey_responses_surveyId_fkey" FOREIGN KEY ("surveyId") REFERENCES "surveys"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "survey_responses" ADD CONSTRAINT "survey_responses_recipientId_fkey" FOREIGN KEY ("recipientId") REFERENCES "survey_recipients"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "survey_answers" ADD CONSTRAINT "survey_answers_responseId_fkey" FOREIGN KEY ("responseId") REFERENCES "survey_responses"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "survey_answers" ADD CONSTRAINT "survey_answers_questionId_fkey" FOREIGN KEY ("questionId") REFERENCES "survey_questions"("id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "survey_answer_options" ADD CONSTRAINT "survey_answer_options_responseId_questionId_fkey" FOREIGN KEY ("responseId", "questionId") REFERENCES "survey_answers"("responseId", "questionId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "survey_answer_options" ADD CONSTRAINT "survey_answer_options_optionId_fkey" FOREIGN KEY ("optionId") REFERENCES "survey_options"("id") ON DELETE NO ACTION ON UPDATE CASCADE;

