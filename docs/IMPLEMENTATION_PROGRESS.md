# CareerPilot AI implementation progress

This file summarizes the current application and the Google Gemini provider migration.

## Existing feature implementation

- React/Vite frontend with authentication, onboarding, profile, careers, assessment, skill-gap, roadmap, project, mentor, interview and progress screens.
- Express/TypeScript backend with the versioned `/api/v1` routes, validation, ownership checks and safe error responses.
- PostgreSQL and Prisma data models for profiles, skills, career recommendations, assessments, learning plans, projects, activity, mentor conversations and interview sessions.
- Profile-aware AI prompts with optional profile context; direct AI forms remain usable without onboarding.
- Server-calculated compatibility, readiness and interview summary scores based on verified inputs.
- Existing additive Prisma migrations and seeded career/skill catalog.

## Gemini provider migration

- AI service uses Google's official `@google/genai` SDK and the Gemini Developer API.
- Default model: `gemini-2.5-flash`; `GEMINI_MODEL` can override it. `GEMINI_FALLBACK_MODEL` optionally enables a 503-only fallback.
- `GEMINI_API_KEY` is validated when backend configuration loads. It is read only in the backend and omitted from API responses and logs.
- Career recommendations, assessment questions, skill-gap analysis, roadmaps, project recommendations, mentor chat and mock interviews all use the centralized Gemini service.
- Structured output is requested as JSON Schema, supports JSON surrounded by Markdown fences, then must pass the existing feature Zod schema and domain checks.
- Empty, malformed, truncated, schema-invalid and provider-error responses return safe API errors; no replacement content is fabricated after a failed call.
- Requests have per-feature timeouts and cancellation handling. Successful generation logs include task, model, attempt count and elapsed time.
- Transient 429/503 errors receive at most three total attempts with exponential jitter and `Retry-After` handling; explicit quota exhaustion and permanent errors are not retried. Identical simultaneous generations share an in-flight call.
- Upstream status, error code, retry timing and safe quota diagnostics are logged without API keys or raw provider messages; success is logged only after a response is accepted.
- `GET /api/v1/health/ai` reports configuration metadata without making a generation request.
- AI tests use mocked SDK results under test-only flags and do not call Google's API.

## Data and UI

This migration changes no Prisma models or database migrations. It does not reset or delete database content. Existing UI styles, dark theme, forms, dashboard, navigation, database relations and API feature request/response contracts are retained.

## Deployment setup

Configure the Render backend with `DATABASE_URL`, `JWT_ACCESS_SECRET`, `FRONTEND_ORIGIN`, `GEMINI_API_KEY`, `GEMINI_MODEL`, `NODE_ENV` and the service-provided `PORT`. Configure the Vercel frontend with `VITE_API_BASE_URL` pointing to the Render API. Never set the Gemini key in frontend variables. Live hosting configuration and deployment remain manual.

## Verification

- `npm run typecheck:server` — passed.
- `npm run build:server` — passed.
- `npm run test:server` — passed, 37/37 tests including mocked Gemini unit coverage and PostgreSQL integration workflows.
- `npm run build` — passed.
- A live Gemini generation was not run because the local backend API key is blank. Mocked tests do not verify external model availability or output quality.
- No Prisma schema or migration changes were made.
