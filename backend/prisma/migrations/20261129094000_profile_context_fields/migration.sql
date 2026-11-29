ALTER TABLE "StudentProfile"
  ADD COLUMN "educationLevel" VARCHAR(40),
  ADD COLUMN "experienceLevel" VARCHAR(20),
  ADD COLUMN "targetCareer" VARCHAR(160),
  ADD COLUMN "learningHoursPerWeek" INTEGER;

ALTER TABLE "StudentProfile"
  ADD CONSTRAINT "StudentProfile_educationLevel_check"
    CHECK ("educationLevel" IS NULL OR "educationLevel" IN ('HIGH_SCHOOL', 'DIPLOMA', 'UNDERGRADUATE', 'POSTGRADUATE', 'DOCTORATE', 'OTHER')),
  ADD CONSTRAINT "StudentProfile_experienceLevel_check"
    CHECK ("experienceLevel" IS NULL OR "experienceLevel" IN ('BEGINNER', 'INTERMEDIATE', 'ADVANCED')),
  ADD CONSTRAINT "StudentProfile_learningHoursPerWeek_check"
    CHECK ("learningHoursPerWeek" IS NULL OR "learningHoursPerWeek" BETWEEN 1 AND 60);
