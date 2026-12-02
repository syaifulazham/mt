-- Survey: answer before the next certificate download (per portal). Additive only.
ALTER TABLE "surveys" ADD COLUMN "managerCertGate" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "surveys" ADD COLUMN "participantCertGate" BOOLEAN NOT NULL DEFAULT false;
