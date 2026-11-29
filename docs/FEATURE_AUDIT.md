# CareerPilot AI feature audit

Audit basis: static review of the existing frontend, API, Prisma schema, seed catalog and tests. No live PostgreSQL or Ollama result is inferred from source code.

| Area | Initial status | Finding |
|---|---|---|
| Onboarding and student profile | PARTIAL | Registration collects names and credentials only. The editable profile lacks education level, target role, experience level and weekly study hours. |
| Career discovery | PARTIAL | Saved recommendations, comparisons and server-computed compatibility scores exist. The small catalog omits sample-case skills and has no explicit target-role profile field. |
| Skill assessment | PARTIAL | AI questions, private answer keys, backend scoring and history exist. Topic performance is shown, but calculated difficulty performance is hidden in the UI. |
| Skill-gap analysis | PARTIAL | Readiness uses recorded profile proficiency and catalog requirements. Current catalog cannot express the supplied Full Stack Developer gaps. |
| Learning roadmap | PARTIAL | 4/8/12/custom durations, saved tasks, task status and pause/resume exist. The form does not collect or send weekly hours, and profile preferences are not used. |
| Project recommendations | PASS (static review) | Generated project detail, save/start, progress and completion paths are connected to persisted APIs. Runtime quality remains dependent on Ollama. |
| Progress dashboard | PASS (static review) | Overview, skills, activity, trends, roadmap tasks and achievements are fetched from authenticated database APIs. |
| AI mentor | PASS (static review) | Profile-grounded chat, conversation history, new conversations and deletion are connected; incomplete replies are rejected before persistence. |
| Interview preparation | PASS (static review) | Role/category question generation, saved answers, server-side AI feedback and history are connected. Aggregate answer scores are computed by the server. |
| Authentication and ownership | PASS (static review) | Registration/login, refresh rotation, protected feature APIs and owner-scoped reads/writes are implemented. |
| Ollama and live inference | UNVERIFIED | Source config targets local Ollama. Prior project notes explicitly say live migrated-model inference was not run due to memory headroom. |
| PostgreSQL integration and builds | UNVERIFIED | Existing tests/docs report earlier passes, but this audit has not yet run the suite or checked the local database. |

## Implementation phases

1. Add missing student context with an additive PostgreSQL migration; capture and edit it in onboarding/profile; expand the catalog required by the supplied examples.
2. Pass saved or entered study hours into roadmap generation and show difficulty-wise assessment results.
3. Run targeted tests, TypeScript checks and builds; classify database/Ollama-dependent behavior from actual results.

## Post-implementation verification

| Area | Current status | Evidence / limitation |
|---|---|---|
| Onboarding and student profile | PASS | Registration and profile edit/load persist education, skills, career interests, experience, target role and weekly hours in PostgreSQL; API integration test and frontend build pass. Browser interaction was not manually exercised. |
| Career discovery | PASS (test fixture) | Recommendation, server-side scores, save and comparison API flow passes. Live model selection and prose remain UNVERIFIED. |
| Skill assessment | PASS (test fixture) | Hidden answer keys, backend scoring, topic/difficulty aggregates and history pass; live question generation remains UNVERIFIED. |
| Skill-gap analysis | PASS (test fixture) | Expanded verified catalog produces the supplied Full Stack skill set; readiness is calculated from recorded proficiency. |
| Learning roadmap | PASS (test fixture) | 12-week / 10-hour request, one task per week, task completion and persistence pass. Genuine Ollama roadmap content remains UNVERIFIED. |
| Project recommendations | PASS (test fixture) | Recommendation and start/progress/complete lifecycle pass; repeated generated titles are rejected. |
| Progress dashboard | PASS | PostgreSQL-backed task, project, skill, assessment, activity and achievement metrics pass; active project average progress is included. |
| AI mentor and interviews | PASS (test fixture) | Context/history/evaluation paths pass; incomplete mentor output is rejected. Genuine Ollama replies/questions/feedback remain UNVERIFIED. |
| Authentication and ownership | PASS | Authentication, refresh, ownership, validation and security tests pass. |
| PostgreSQL migrations | PASS | Both additive migrations applied; Prisma reports schema up to date. Existing user rows were not removed. |
| Backend and frontend builds | PASS | Backend TypeScript check/build and frontend production build pass. |
| Local Ollama availability | PASS (availability only) | `llama3.1:8b` appears in `http://localhost:11434/api/tags`. No live generation was started. |
| Automated suite | PASS | 37/37 tests pass. The original `tsx` runner failed before loading tests because `os.userInfo()` returned host `ENOMEM`; the backend test script now compiles and invokes Node's test runner on the emitted JavaScript. |

The scenario tests use test-only AI fixtures (`NODE_ENV=test` and `AI_TEST_MOCK=true`). They verify data flow and persistence, not genuine model output. The [UnsaidTalks hackathon listing](https://unstop.com/hackathons/ai-powered-career-development-hackathon-unsaidtalks-education-1821954/amp) confirms career discovery, skill assessment/gap analysis, personalised roadmaps, projects and progress as core areas; the detailed three sample inputs in the user request were used for the scenario tests.

The repeatable test command is:

```powershell
npm run test:server
```

