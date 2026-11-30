-- Event competitions ranked within each class grade (Darjah / Tingkatan).
ALTER TABLE "event_competitions" ADD COLUMN "rankByGrade" BOOLEAN NOT NULL DEFAULT false;
