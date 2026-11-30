# CareerPilot AI feature audit

This audit describes the current source architecture and the previously implemented feature workflows. Automated AI fixtures verify application data flow, not live Gemini output.

| Area | Current implementation | Verification limits |
|---|---|---|
| Onboarding and student profile | Registration and profile editing support education, skills, career interests, experience, target role and weekly study hours. | Browser interaction has not been manually exercised in this migration. |
| Career discovery | Recommendations use the career catalog and profile context; fit scores are calculated by the server. | Live Gemini recommendation quality requires a configured key and a live request. |
| Skill assessments | Generated questions keep answer keys private until submission; scoring and topic/difficulty summaries are server-side. | Automated fixture output does not establish live model quality. |
| Skill-gap analysis | Requirements come from the verified skill catalog; proficiency is based on saved student data. | Live Gemini prose and explanation quality remain unverified until an API call is made. |
| Learning roadmap | Plans use request or profile study-hour preferences, are validated and persisted with task state. | Live Gemini content has not been verified by fixture tests. |
| Project recommendations | Suggestions are validated, persisted and connected to the start/progress/complete workflow. | Live Gemini project quality remains unverified. |
| Progress dashboard | Metrics, activity, trends, skills, roadmap tasks and achievements use persisted database records. | Runtime requires the configured PostgreSQL instance. |
| AI mentor | Chat uses optional student context, bounded conversation history and rejects incomplete responses before persistence. | Live Gemini replies remain unverified without a real API call. |
| Interview preparation | Questions and evaluations are validated and saved; aggregate scores are calculated by the server. | Live Gemini questions and feedback remain unverified. |
| Authentication and data ownership | Access and refresh flows, owner-scoped operations, request validation and safe errors are implemented. | Backend integration tests require a configured PostgreSQL database. |
| Gemini integration | A centralized backend service calls Gemini through `@google/genai`; structured results pass existing Zod and domain checks. | Unit tests use mocked SDK responses. `GET /api/v1/health/ai` confirms configuration, not external reachability. |
| Current checks | Backend type-check, backend build, 37/37 backend tests and frontend production build pass. | Live Gemini generation was not run because no API key was configured locally. |
| PostgreSQL schema | The provider migration introduces no Prisma schema changes or database migration. | Database was not modified as part of this provider change. |

## Gemini service behavior

- API key is required by backend configuration and never returned to clients.
- `gemini-2.5-flash` is the default model; `GEMINI_MODEL` selects another enabled model. `GEMINI_FALLBACK_MODEL` optionally enables a 503-only fallback.
- Text responses and JSON Schema-constrained responses use one centralized client.
- Fenced JSON is supported, then output is parsed and validated against feature Zod schemas.
- Empty, malformed, truncated, semantically inconsistent and provider-failure responses are errors; the application does not silently generate fallback AI content.
- API keys, prompts and provider response bodies are not written to application logs.

## Remaining live verification

Set a valid `GEMINI_API_KEY` in the backend environment, start the backend and exercise the AI features to verify the configured account's model access and generated content. The mocked unit and integration tests are not substitutes for this live check. Hosting configuration for Render and Vercel is documented in the README and remains a manual deployment step.
