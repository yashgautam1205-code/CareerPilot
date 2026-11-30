# CareerPilot AI

CareerPilot AI is a full-stack career development platform for students. It combines a React 19 and TypeScript frontend with a Node.js, Express and TypeScript API, PostgreSQL 18, Prisma 6.19 and the official Google Gemini API.

## 🚀 Project Links

- **Live Application:** [CareerPilot AI](https://career-pilot-mauve.vercel.app/)
- **Project Demo Video:** [Watch Demo on Google Drive](https://drive.google.com/drive/folders/1OfXwT3IRvxa8SPYZJO3SJKwzSs3rAPHA?usp=sharing)

## Architecture

```text
React 19 + Vite frontend (Vercel)
        │ HTTPS requests to /api/v1
        ▼
Express + TypeScript backend (Render)
  ├── Prisma 6.19 ── PostgreSQL 18
  └── @google/genai ── Google Gemini API
```

AI requests go from the browser to the backend API. The backend adds profile context, calls the official Google Gemini API through the `@google/genai` SDK, validates structured results with the existing Zod schemas, then returns or saves feature data. The Gemini API key stays in the backend environment and is never sent to the frontend.

## Features

- Career discovery and recommendations
- Skill assessments and skill-gap analysis
- Personalized learning roadmaps and project recommendations
- Progress tracking
- AI mentor conversations
- Mock interview preparation and evaluation
- Student onboarding, profiles, saved career interests and learning goals

The existing dark theme, forms, dashboard, navigation and feature workflows are preserved. AI-backed forms remain usable without completing onboarding; profile context improves personalization when available.

## Technology

| Layer | Technology |
|---|---|
| Frontend | React 19, TypeScript, Vite |
| Backend | Node.js, Express, TypeScript |
| Database | PostgreSQL 18 |
| ORM | Prisma 6.19 |
| AI | Google Gemini API via @google/genai SDK |
| Hosting | Vercel frontend, Render backend |

## Requirements

- Node.js 20 or newer and npm
- PostgreSQL
- A Google Gemini API key from [Google AI Studio](https://aistudio.google.com/apikey)

## Install

From the project root:

```bash
npm install
npm install --prefix backend
```

Copy `backend/.env.example` to `backend/.env`, then configure the backend values:

```dotenv
NODE_ENV=development
PORT=4000
FRONTEND_ORIGIN=http://localhost:5173
DATABASE_URL="postgresql://USER:PASSWORD@HOST:5432/careerpilot_ai?schema=public"
JWT_ACCESS_SECRET=
GEMINI_API_KEY=
GEMINI_MODEL=gemini-2.5-flash
GEMINI_FALLBACK_MODEL=gemini-2.5-flash-lite
GEMINI_TIMEOUT_MS=45000
GEMINI_MAX_RETRIES=2
GEMINI_RETRY_BASE_DELAY_MS=250
GEMINI_RETRY_MAX_DELAY_MS=2000
# Optional overall deadlines (milliseconds), if a task needs a different budget:
GEMINI_ROADMAP_TIMEOUT_MS=
GEMINI_ASSESSMENT_TIMEOUT_MS=
GEMINI_CAREER_TIMEOUT_MS=
GEMINI_CHAT_TIMEOUT_MS=
GEMINI_INTERVIEW_TIMEOUT_MS=
GEMINI_PROJECT_TIMEOUT_MS=
GEMINI_SKILL_GAP_TIMEOUT_MS=
```

Create a Gemini API key in Google AI Studio and set it as `GEMINI_API_KEY`. The backend requires the key at startup. `GEMINI_MODEL` defaults to `gemini-2.5-flash`; `GEMINI_FALLBACK_MODEL` defaults to no fallback unless configured. Both models must support the Gemini Developer API and structured JSON output. Task-specific deadline variables override the task's built-in budget; `GEMINI_TIMEOUT_MS` is used when a call has no task-specific budget.

Set `JWT_ACCESS_SECRET` to a cryptographically random value of at least 32 bytes. Generate one locally with:

```bash
node -e "console.log(require('node:crypto').randomBytes(48).toString('base64url'))"
```

Keep the secret in the ignored `backend/.env`. Never place it in a frontend variable or frontend code; Vite variables are public to browser users.

The frontend optionally accepts a `.env.local` file:

```dotenv
VITE_API_BASE_URL=/api/v1
```

The Vite development proxy forwards `/api` to `http://localhost:4000`. Both `.env` and `.env.local` files are excluded from Git.

## Database setup

Set `DATABASE_URL` to the intended local PostgreSQL database. Generate Prisma Client, apply the existing additive migrations and seed the starter catalog:

```bash
npm run prisma:generate
npm run prisma:migrate
npm run prisma:seed
```

Migrations create or extend schema and catalog data. Do not reset the database or delete existing records. Open Prisma Studio with `npm run prisma:studio`.

## Run locally

Start PostgreSQL, then run the backend and frontend in separate terminals from the project root:

```bash
npm run dev:server
npm run dev
```

Or start both with:

```bash
npm run dev:all
```

The backend listens on port 4000 by default. It validates `GEMINI_API_KEY` during startup, so add a key to `backend/.env` before starting it.

## Gemini service and reliability

All AI work uses one backend Gemini service (`backend/src/services/gemini.ts`). It supports plain-text mentor replies and structured JSON generation. For structured features it sends a JSON Schema via `responseMimeType: application/json` and `responseSchema`, parses the result, and validates it against the feature's existing Zod schema. Invalid, empty, truncated or schema-invalid output produces a safe API error; the backend does not invent replacement content when Gemini fails.

Requests have feature-specific timeouts and can be cancelled when a client disconnects. Transient 429 rate limits and 503 service overloads receive at most three total attempts with exponential jitter; `Retry-After` is honored when the provider exposes it. Explicitly exhausted quota and permanent authentication/configuration errors are not retried. Identical simultaneous generations share one in-flight request. Logs include upstream status, safe error codes and quota diagnostics without prompts, API keys or provider error text.

`GET /api/v1/health/ai` reports whether Gemini configuration is present and returns the provider and model names. It does not make a billable generation request or test external network reachability. `GET /api/v1/health/integrations` combines this configuration status with PostgreSQL connectivity.

## Development checks

```bash
npm run typecheck:server
npm run build:server
npm run test:server
npm run build
```

Backend integration tests use the configured PostgreSQL database and remove only the test users they create. AI unit tests use mocked responses and do not require a real API key. The frontend has no separate test script configured.

## API

The versioned API prefix is `/api/v1`. Key endpoints include:

| Method | Endpoint | Description |
|---|---|---|
| GET | `/api/v1/health` | Backend health |
| GET | `/api/v1/health/database` | PostgreSQL status |
| GET | `/api/v1/health/ai` | Gemini configuration status |
| GET | `/api/v1/health/integrations` | Database and AI configuration status |
| POST/GET | `/api/v1/careers/recommendations` | Generate and list career recommendations |
| POST | `/api/v1/assessments/generate` | Generate assessment questions |
| POST/GET | `/api/v1/skill-gaps/analyze` | Analyze and list skill gaps |
| POST/GET | `/api/v1/roadmaps/generate` | Generate and list roadmaps |
| POST/GET | `/api/v1/projects/recommend` | Generate project recommendations |
| POST/GET | `/api/v1/mentor/chat` | Chat with the AI mentor |
| GET/POST | `/api/v1/interviews/categories` | List categories and start interview preparation |

The API also provides authentication, profile, career catalog, assessment submission/history, roadmap task management, project progress, activity, trends and interview evaluation routes. Protected endpoints require a bearer access token. Refresh sessions use an HttpOnly cookie.

## Deploy

### Render backend

Create a Render Node web service with `backend` as its root directory. Use `npm ci && npm run prisma:generate && npm run build` as the build command and `npm start` as the start command. Set these variables in the Render service environment:

```text
NODE_ENV=production
PORT=<Render-provided port>
FRONTEND_ORIGIN=https://<your-vercel-domain>
DATABASE_URL=<managed PostgreSQL connection string>
JWT_ACCESS_SECRET=<random secret of at least 32 bytes>
GEMINI_API_KEY=<Gemini API key>
GEMINI_MODEL=gemini-2.5-flash
GEMINI_FALLBACK_MODEL=gemini-2.5-flash-lite
GEMINI_TIMEOUT_MS=45000
GEMINI_MAX_RETRIES=2
GEMINI_RETRY_BASE_DELAY_MS=250
GEMINI_RETRY_MAX_DELAY_MS=2000
```

Use the managed PostgreSQL connection string required by the Render service. Configure a pre-deploy command of `npx prisma migrate deploy --schema prisma/schema.prisma` so the existing migrations are applied before the new backend starts. Do not run `prisma migrate reset`. Configure secrets through Render's environment settings; do not place them in source control.

### Vercel frontend

Import the repository as a Vite frontend project and build from the repository root with `npm run build`. Set `VITE_API_BASE_URL` to the Render API URL ending in `/api/v1`, for example `https://<render-service>.onrender.com/api/v1`. Set the matching Vercel origin in Render's `FRONTEND_ORIGIN`. Do not add Gemini or database credentials to Vercel frontend variables.

Deployments are manual; this repository setup does not change live Render or Vercel services.

## Security and third-party service disclosure

- Google Gemini API receives AI prompts and relevant student profile or feature context sent by the backend. Do not include data that should not be processed by Google AI services.
- Gemini credentials are read only by the backend and are never returned by API endpoints or exposed to Vite.
- Database and JWT secrets belong only in backend environment variables.
- CORS is restricted to `FRONTEND_ORIGIN`; Helmet supplies baseline HTTP security headers.
- API errors avoid exposing provider response bodies, credentials and stack traces.
- Generated responses can be inaccurate. Structured results are validated against application schemas, and user-facing career guidance should be reviewed by the student.

## Documentation and verification status

See [the implementation progress notes](./docs/IMPLEMENTATION_PROGRESS.md) and [the feature audit](./docs/FEATURE_AUDIT.md) for existing feature coverage and verification limits. Automated fixture tests verify request handling and persistence; they are not evidence of live Gemini generation.