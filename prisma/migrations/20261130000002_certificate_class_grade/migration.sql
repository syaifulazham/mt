-- Certificate snapshot: the recipient's class grade (Darjah / Tingkatan),
-- printed by the class_grade field token. Nullable; issued rows are untouched.
ALTER TABLE "certificates" ADD COLUMN "classGrade" TEXT;
