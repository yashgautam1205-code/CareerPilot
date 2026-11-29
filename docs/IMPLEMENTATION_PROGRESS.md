# CareerPilot AI — Implementation Progress

This document tracks progress across Phases 3–11. It is updated at the end of each phase.

## Status legend
- [x] done & verified
- [~] in progress
- [ ] not started
- [!] blocked / needs decision

## Phase 1–2 (baseline, already complete)
- [x] Backend foundation, PostgreSQL, Prisma, AI provider health endpoints
- [x] Auth (register/login/refresh/logout/me), profiles, learning goals, catalogs
- [x] Security hardening (CSRF/origin, cookies, rate limit, DB CHECK constraints)
- [x] 12/12 tests, backend + frontend builds

## Phase 3 — AI Career Discovery
- [x] Models: CareerRecommendation, SavedCareer
- [x] Service + routes + validation (POST/GET recommendations, compare, interests)
- [x] Tests (ai.test.ts)

## Phase 4 — Skill Assessment
- [x] Models: Assessment, AssessmentQuestion, AssessmentResult
- [x] Service + routes + validation (answers never exposed pre-submit, server scoring)
- [x] Tests

## Phase 5 — Skill-Gap Analysis
- [x] Model: SkillGap
- [x] Service + routes + validation (server clamps current proficiency to verified data)
- [x] Tests

## Phase 6 — Learning Roadmap
- [x] Models: Roadmap, RoadmapTask
- [x] Service + routes + validation (generate, task toggle, pause/resume)
- [x] Tests

## Phase 7 — Project Recommendations
- [x] Models: ProjectRecommendation, StudentProject
- [x] Service + routes + validation (recommend, start, progress, complete)
- [x] Tests

## Phase 8 — Progress Tracking
- [x] Models: ActivityRecord, Achievement
- [x] Service + routes (overview/activity/skills/trends/achievements from real records)
- [x] Tests

## Phase 9 — AI Mentor + Interview Prep
- [x] Models: MentorConversation, MentorMessage, InterviewSession, InterviewQuestion, InterviewAnswer
- [x] Service + routes + validation (chat, conversations, interview start/answer/evaluate/history)
- [x] Tests

## Phase 10 — Frontend Integration
- [x] Auth wiring (AuthProvider, session restore, login/register/logout, refresh-on-401)
- [x] Protected app gating with premium dark AuthScreen (design preserved)
- [x] Real progress metrics + skills wired into the existing dashboard (loading/empty states)
- [x] Logout control in sidebar profile row

## Phase 11 — Testing / Deployment / Hackathon
- [x] Automated test and build verification (37/37 tests, backend + frontend production builds)
- [x] Deployment config + docs + deliverables (README, env examples, AI disclosure)
- [x] Prisma schema validation and non-destructive migration status check

## Notes
- AI calls are routed only to local Ollama using `llama3.1:8b`.
- Automated fixtures are enabled only with `NODE_ENV=test` and `AI_TEST_MOCK=true`; they are not production AI responses.
- All migrations are additive; no resets, no data deletion.

## Local Ollama migration
- [x] Provider abstraction uses only the loopback Ollama API; no external AI provider fallback.
- [x] Structured generations send JSON Schema and are parsed and validated by feature Zod schemas.
- [x] One-generation concurrency gate, feature-specific timeouts, client-disconnect cancellation and RAM/inference telemetry added.
- [x] Mentor uses plain-text conversation output, bounded recent history, a 320-token limit and a 110-second timeout; token-limit termination is reported separately and incomplete replies are not persisted.
- [x] Career compatibility, skill readiness and interview aggregate scores are calculated server-side from verified inputs.
- [x] Existing feature pages remain connected to backend APIs; the premium dark UI and database-driven progress tracking are preserved.
- [x] Automated fixtures, production builds, Prisma validation and database migration status passed.
- [!] Post-migration genuine inference was not run: available RAM was about 2.9 GiB, while a prior real Llama call starting at 3.22 GiB fell to 0.40 GiB and generated at roughly 5 tokens/second.
- [ ] Career, assessment, skill-gap, roadmap, projects, mentor and interview generation remain unverified with the migrated provider until adequate memory headroom is available.

## Phase 12 — Profile completeness and scenario audit
- [x] Registration onboarding and editable profile include education level, semester, institution, skills, career interests, experience, target role and weekly study hours.
- [x] Additive PostgreSQL migration adds optional profile context and database checks; a second data migration expands skill and career requirements without deleting rows.
- [x] Career catalog covers the supplied AI/ML and Full Stack skill-gap scenarios.
- [x] Roadmap generation uses profile or request study hours and validates a weekly task for 4-, 8- and 12-week plans.
- [x] Assessment UI displays both topic and difficulty performance.
- [x] Interview prompts use profile context and the saved target role; interview results display a server-score-based aggregate.
- [x] Dashboard includes in-progress project count and average progress from PostgreSQL.
- [x] Added onboarding persistence, catalog, dashboard progress and all three scenario workflow tests.
- [x] 37/37 compiled backend tests, backend build, frontend build and migration status verified.
- [!] Genuine Ollama generation was not run. Model availability was confirmed without starting inference.

## Prior frontend integration
- [x] Frontend fully connected: CareerDiscovery, SkillAssessment, SkillGapAnalysis, RoadmapView, ProjectsView, MentorChat, InterviewPrep — all real APIs with loading/empty/error states; premium dark design preserved.
- [x] No preview content remains in integrated features; no fake AI results shown.
