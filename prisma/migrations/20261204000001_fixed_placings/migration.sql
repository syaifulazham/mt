-- Placings fixed by the organizers ([{ teamId, position }]), see src/lib/resultsRankings.ts
ALTER TABLE "event_competitions" ADD COLUMN "fixedPlacings" JSONB;
