-- Additive CHECK constraints for validated profile/catalog fields.
-- These enforce at the database level the same bounds validated by the API
-- (zod schemas) so invalid data cannot be inserted through any path.

-- StudentProfile.semester must be within a typical 1..16 range when present.
ALTER TABLE "StudentProfile"
  ADD CONSTRAINT "StudentProfile_semester_check"
  CHECK ("semester" IS NULL OR ("semester" >= 1 AND "semester" <= 16));

-- StudentProfile.graduationYear must be within a plausible range when present.
ALTER TABLE "StudentProfile"
  ADD CONSTRAINT "StudentProfile_graduationYear_check"
  CHECK ("graduationYear" IS NULL OR ("graduationYear" >= 2000 AND "graduationYear" <= 2200));

-- StudentSkill.proficiency is a 0..5 scale.
ALTER TABLE "StudentSkill"
  ADD CONSTRAINT "StudentSkill_proficiency_check"
  CHECK ("proficiency" >= 0 AND "proficiency" <= 5);

-- CareerSkillRequirement.requiredLevel is a 1..5 scale.
ALTER TABLE "CareerSkillRequirement"
  ADD CONSTRAINT "CareerSkillRequirement_requiredLevel_check"
  CHECK ("requiredLevel" >= 1 AND "requiredLevel" <= 5);

-- StudentCareerInterest.sortOrder must be non-negative.
ALTER TABLE "StudentCareerInterest"
  ADD CONSTRAINT "StudentCareerInterest_sortOrder_check"
  CHECK ("sortOrder" >= 0);