# CareerPilot AI

CareerPilot AI is an AI-powered career development platform for students. This repository includes the existing React frontend and Express backend.

## Phase status

**Phase 1 complete:** React/Vite frontend preserved; Express/TypeScript API, versioned health routes and Prisma/PostgreSQL configuration are in place.

**Phase 2 complete:** PostgreSQL schema and additive migrations (including `CHECK` constraints), password authentication, JWT access tokens, rotating refresh sessions with reuse detection, CSRF/origin-protected cookie endpoints, protected profile APIs, skill/career catalogs and learning-goal APIs are implemented and tested against local PostgreSQL.

**Phases 3–9 complete (backend + AI):** AI career discovery, skill assessments, skill-gap analysis, personalised roadmaps, project recommendations, progress tracking, AI mentor and mock interviews — backed by PostgreSQL and local Ollama inference with server-side validation and ownership checks.

**Phase 10 complete (frontend integration):** authentication (register/login/logout/session restore), protected dashboard gating with a premium dark auth screen, and every feature page (career discovery, assessments, skill-gap, roadmap, projects, mentor, interviews, progress) connected to real backend APIs with loading/empty/error states — the premium dark design is preserved.

**Phase 11 complete (hardening & deliverables):** Backend + frontend builds, Prisma validation and migration status; its test count was superseded by the Phase 12 audit below.

**Phase 12 complete (profile and sample-case audit):** Registration and profile editing now capture education, skills, career direction, experience and weekly study hours; the career catalog includes AI/ML and Full Stack requirements; roadmaps use weekly-hour preferences; assessment difficulty performance and active project progress are visible. Additive migrations were applied locally, and 37/37 backend tests plus both production builds pass. See [the feature audit](./docs/FEATURE_AUDIT.md) for verification limits.

**Local AI migration:** all AI features use the backend-only Ollama provider and `llama3.1:8b`; structured responses are constrained with JSON Schema and validated with Zod. Progress tracking remains database-driven.

The existing frontend keeps its premium dark dashboard, navigation and charts. No authentication or profile forms existed previously, so a minimal, on-brand auth screen was added and the dashboard now shows real metrics for signed-in students.

Live inference is intentionally serialized because this laptop has limited memory headroom. Response times depend on model load and prompt size; see [the implementation progress notes](./docs/IMPLEMENTATION_PROGRESS.md).

## Technology stack

| Layer | Technology |
|---|---|
| Frontend | React, TypeScript, Vite |
| Backend | Node.js, Express, TypeScript |
| Database | PostgreSQL |
| ORM | Prisma |
| AI | Local Ollama (`llama3.1:8b`) |
| Package manager | npm |

## Architecture

```text
CareerPilot-AI/
├── src/
│   ├── components/AuthScreen.tsx
│   ├── context/AuthContext.tsx
│   ├── services/api.ts, session.ts
│   ├── App.tsx
│   ├── main.tsx
│   └── styles.css
├── backend/
│   ├── prisma/
│   │   ├── migrations/
│   │   ├── schema.prisma
│   │   └── seed.ts
│   ├── prisma.config.ts
│   └── src/
│       ├── config/
│       ├── controllers/
│       ├── middleware/
│       ├── routes/
│       ├── schemas/
│       ├── services/
│       ├── tests/
│       ├── app.ts
│       └── server.ts
└── README.md
```

The premium responsive frontend is preserved. AI generation runs only in the backend; the frontend never calls Ollama directly.

## Prerequisites

- Node.js 20 or newer
- npm
- PostgreSQL (local database used by this project)
- Ollama with the `llama3.1:8b` model installed locally

## Installation

```bash
npm install
npm install --prefix backend
```

## Environment configuration

Backend: copy `backend/.env.example` to `backend/.env`:

```text
NODE_ENV=development
PORT=4000
FRONTEND_ORIGIN=http://localhost:5173

DATABASE_URL="postgresql://USER:PASSWORD@HOST:5432/careerpilot_ai?schema=public"

JWT_ACCESS_SECRET=
AI_PROVIDER=ollama
OLLAMA_BASE_URL=http://localhost:11434
OLLAMA_MODEL=llama3.1:8b
OLLAMA_KEEP_ALIVE=30s
OLLAMA_NUM_CTX=2048
```

Set `JWT_ACCESS_SECRET` to a cryptographically random value of at least 32 bytes. Generate it locally with:

```bash
node -e "console.log(require('node:crypto').randomBytes(48).toString('base64url'))"
```

Paste it only into the ignored `backend/.env`; never commit or share it.

Frontend: optionally copy `.env.example` to `.env.local`:

```text
VITE_API_BASE_URL=/api/v1
```

Never commit `.env` or `.env.local`. The Vite proxy forwards `/api` to `http://localhost:4000`.

## PostgreSQL setup

Use the local PostgreSQL database `careerpilot_ai` and set `DATABASE_URL` in `backend/.env`.

Generate the Prisma client, apply the schema migration, and seed the starter skill/career catalog:

```bash
npm run prisma:generate
npm run prisma:migrate
npm run prisma:seed
```

The migrations are additive and safe to apply: the Phase 2 migrations create the auth/profile/catalog tables and constraints; `20261129094000_profile_context_fields` adds nullable onboarding fields with checks; `20261129094500_expand_career_catalog` upserts the additional skill and career catalog entries used by the sample scenarios. Do not use `prisma migrate reset` with your local database. Open Prisma Studio with:

```bash
npm run prisma:studio
```

The backend will start without database credentials. `/api/v1/health/database` accurately reports `not_configured` in that state. Do not run migrations against an unconfigured database.

## Start the local application

Start PostgreSQL using its installed service. Ollama commonly runs as a background service; if it is not running, start it manually. Confirm the configured model is available:

```powershell
if ((Get-Service -Name 'postgresql-x64-18').Status -ne 'Running') { Start-Service -Name 'postgresql-x64-18' }
ollama list
```

If Ollama is not already running, start `ollama serve` in its own terminal.

In separate terminals from the project root:

```powershell
npm run dev:server
npm run dev
```

If the database has not yet been initialized, use the existing additive Prisma migrations only after confirming `DATABASE_URL` points to the intended local database. Never use `prisma migrate reset`.

## Local Ollama setup

Install Ollama locally and ensure `llama3.1:8b` is already available. Keep the Ollama listener bound to loopback (`localhost`); the backend rejects non-local base URLs. Start Ollama before using AI features. The backend serializes generations to one at a time and returns a retryable `503 AI_BUSY` if another generation is active. Calls have feature-specific timeouts and are cancelled when the client disconnects.

The central provider lives in `backend/src/services/ollama.ts`. Structured features send a JSON Schema to Ollama, then parse and validate the returned payload with their existing Zod schemas. Truncated, malformed, incomplete or semantically inconsistent output is rejected rather than filled with fabricated values. Career fit, readiness and interview aggregate scores are calculated from verified database/profile data on the server.

The `/api/v1/health/ollama` endpoint checks both local API reachability and model availability; `/api/v1/health/integrations` also checks PostgreSQL. Automated tests use deterministic fixtures only when both `NODE_ENV=test` and `AI_TEST_MOCK=true`; those fixtures are not available in production.

## Development commands

Frontend only:

```bash
npm run dev
```

Backend only:

```bash
npm run dev:server
```

Frontend and backend together:

```bash
npm run dev:all
```

## Production builds

```bash
npm run build
npm run build:server
npm run typecheck:server
```

Run the built backend:

```bash
cd backend
npm start
```

## API endpoints

| Method | Endpoint | Description |
|---|---|---|
| GET | `/` | API welcome |
| GET | `/api/v1/health` | Backend health |
| GET | `/api/v1/health/database` | PostgreSQL status |
| GET | `/api/v1/health/ollama` | Local Ollama and configured model status |
| GET | `/api/v1/health/integrations` | Overall integration status |
| POST | `/api/v1/auth/register` | Register a student and create a profile |
| POST | `/api/v1/auth/login` | Sign in |
| POST | `/api/v1/auth/refresh` | Rotate refresh session and issue an access token |
| POST | `/api/v1/auth/logout` | Revoke refresh session and clear its cookie |
| GET | `/api/v1/auth/me` | Get current authenticated user |
| GET | `/api/v1/profile` | Get profile, skills, career interests and learning goals |
| PATCH | `/api/v1/profile` | Update profile and catalog selections |
| POST/PATCH/DELETE | `/api/v1/profile/learning-goals[/:goalId]` | Manage learning goals |
| GET | `/api/v1/skills` | List skills (optional `?category=` filter) |
| GET | `/api/v1/career-paths` | List active career-path catalog entries |
| POST/GET | `/api/v1/careers/recommendations` | Generate / list AI career recommendations |
| GET | `/api/v1/careers/:careerId` | Get a saved career recommendation |
| POST | `/api/v1/careers/compare` | Compare saved career recommendations |
| GET/POST/DELETE | `/api/v1/careers/interests[/:slug]` | Manage saved career interests |
| GET | `/api/v1/assessments/categories` | List assessment categories |
| POST | `/api/v1/assessments/generate` | Generate an assessment (answers hidden) |
| GET | `/api/v1/assessments/:id` | Get an assessment |
| POST | `/api/v1/assessments/:id/submit` | Submit answers, get a validated result |
| GET | `/api/v1/assessments/history` · `/results/:resultId` | Assessment history and results |
| POST/GET | `/api/v1/skill-gaps/analyze` · `/` | Generate / list skill-gap reports |
| GET/POST | `/api/v1/skill-gaps/:id` · `/refresh` | Get / refresh a skill-gap report |
| POST/GET | `/api/v1/roadmaps/generate` · `/` | Generate / list roadmaps |
| GET/PATCH | `/api/v1/roadmaps/:id` | Get / update a roadmap |
| PATCH | `/api/v1/roadmaps/tasks/:taskId` | Mark a roadmap task done/pending |
| POST | `/api/v1/roadmaps/:id/pause` · `/resume` | Pause / resume a roadmap |
| POST/GET | `/api/v1/projects/recommend` · `/recommendations` | Generate / list project ideas |
| GET/POST | `/api/v1/projects` · `/:id/start` | List your projects / start one |
| PATCH/POST | `/api/v1/projects/:id/progress` · `/complete` | Update progress / complete |
| GET | `/api/v1/progress/overview` · `/activity` · `/skills` · `/trends` · `/achievements` | Real progress metrics |
| POST/GET/DELETE | `/api/v1/mentor/chat` · `/conversations[/:id]` | AI mentor chat and history |
| GET/POST | `/api/v1/interviews/categories` · `/start` | Interview categories / start a session |
| POST | `/api/v1/interviews/:id/answer` · `/evaluate` | Answer / evaluate a mock interview |
| GET | `/api/v1/interviews/history` · `/:id` | Interview history and detail |

Protected endpoints require `Authorization: Bearer <access-token>`. Access tokens expire after 15 minutes. Refresh tokens are opaque, stored as hashes, rotated on refresh, and delivered only through an HttpOnly cookie. Logout revokes the active session, which also invalidates its access token.

Responses use this success shape:

```json
{
  "success": true,
  "message": "CareerPilot AI backend is healthy",
  "data": {
    "service": "careerpilot-ai-api",
    "status": "healthy"
  }
}
```

## Security notes

- `.env`, `.env.local`, `.env.*.local`, `node_modules`, build output and logs are ignored.
- Database and JWT signing secrets must only exist in backend environment variables.
- Do not add `DATABASE_URL`, `JWT_ACCESS_SECRET` or Ollama configuration to Vite variables or frontend files.
- CORS is credentialed but restricted to `FRONTEND_ORIGIN`; no wildcard origin is used.
- Helmet adds baseline HTTP security headers.
- Passwords use bcrypt hashing (cost 12). Refresh tokens are hashed (SHA-256) before persistence.
- API errors use consistent JSON responses and do not expose secrets, stack traces or internal database errors.
- Registration and login are rate limited (10 attempts per 15 minutes per client) and return `429` with `RATE_LIMITED`.
- Refresh and logout are browser-only, cookie-authenticated endpoints protected by CSRF/origin checks: a missing or untrusted `Origin` (or `Referer`) is rejected with `403 UNTRUSTED_ORIGIN`. This complements the refresh cookie's `HttpOnly`, `SameSite=Lax`, `Secure` (production) and path-scoped (`/api/v1/auth`) attributes.
- Database `CHECK` constraints enforce the same bounds as the API validation for `semester` (1–16), `graduationYear` (2000–2200), skill `proficiency` (0–5), career `requiredLevel` (1–5) and `sortOrder` (≥ 0), so invalid data cannot be inserted through any path.

## Verification

Run the backend type-check, build and the automated test suite:

```bash
npm run typecheck:server
npm run build:server
npm run test:server
npm run build
```

The test suite (`backend/src/tests/`) runs five isolated files:

- `phase2.integration.test.ts` — registration, duplicate email, login, incorrect password, invalid input, missing token, profile update, skill/career catalogs, learning goals, refresh rotation, refresh reuse rejection, logout revocation.
- `security.test.ts` — cookie flags (HttpOnly/SameSite/path), CSRF/origin rejection, token expiry, ownership/isolation, input validation, safe errors and health endpoints.
- `rate-limit.test.ts` — deterministic `429` after the authentication threshold (runs in its own process so the in-memory limiter is isolated).
- `ai.test.ts` — AI feature and progress workflows using test-only fixtures (`NODE_ENV=test` and `AI_TEST_MOCK=true`).
- `ollama-unit.test.ts` — provider schema conversion, Zod validation, incomplete/malformed output, safe provider errors, cancellation, timeout and health behavior.
- `e2e.test.ts` — the complete student workflow (register → profile → careers → assessment → skill-gap → roadmap → projects → mentor → interview → progress) plus invalid login and unauthorized access.

The integration tests expect the configured local PostgreSQL database with migrations applied and the catalog seeded. They create unique temporary students and delete only those test-owned records afterward; real user data is never touched.

Prisma CLI configuration lives in `backend/prisma.config.ts` (schema path + seed command), which replaces the deprecated `package.json#prisma` block and removes the Prisma 6 deprecation warning. The config loads `.env` via `dotenv` so `prisma db seed` receives `DATABASE_URL`.

## Deployment

The app is intended to run locally with Ollama bound to loopback. A cloud backend cannot use this local Ollama endpoint without a separately secured private network arrangement; do not expose port 11434 publicly.

- **Frontend (static):** run `npm run build` and host the `dist/` folder on any static host. Set `VITE_API_BASE_URL` to the deployed API base URL (e.g. `https://api.example.com/api/v1`) at build time.
- **Backend (Node.js):** run `npm run build:server` and start with `npm --prefix backend start`. Set `NODE_ENV`, `PORT`, `FRONTEND_ORIGIN`, `DATABASE_URL`, `JWT_ACCESS_SECRET`, `AI_PROVIDER=ollama`, `OLLAMA_BASE_URL=http://localhost:11434` and `OLLAMA_MODEL=llama3.1:8b`.
- **Database:** use a managed PostgreSQL instance; set `DATABASE_URL` and run `npx prisma migrate deploy --schema prisma/schema.prisma` (never `migrate reset`).
- **Secrets:** provide all secrets through the platform's environment variables; never commit `.env`.

No deployment URL is included because none has been provisioned. Add the real URL here once deployed.

## Hackathon deliverables

- **Problem statement:** students lack a personalised, data-driven way to discover careers, assess skills, close gaps and prepare for interviews.
- **Solution:** CareerPilot AI — an AI-powered career development platform (career discovery, assessments, skill-gap analysis, roadmaps, projects, progress, mentor, mock interviews).
- **Architecture:** React/Vite SPA → Express/TypeScript REST API (`/api/v1`) → PostgreSQL via Prisma and local Ollama inference. See the tree above.
- **Tech stack:** React, TypeScript, Vite, Node.js, Express, PostgreSQL 18, Prisma 6.19, Ollama, JWT auth.
- **Screenshots:** add screenshots of the dashboard, auth screen and key flows under `docs/screenshots/` (none committed yet).
- **Demo video outline:** (1) register/login, (2) generate career recommendations, (3) take an assessment, (4) view skill gaps, (5) generate a roadmap and complete a task, (6) get a project, (7) view progress, (8) chat with the mentor and run a mock interview.
- **Demo recording URL:** _placeholder — add the real recording link once available._
- **AI/tools disclosure:** AI generation uses only the local Ollama `llama3.1:8b` model. Structured output is validated server-side; scores are computed from supplied profile data. Automated fixture tests are not evidence of live inference.

## Upcoming phases

Future work: continue live feature verification under adequate memory headroom, richer visualisations and any explicitly approved deployment.
