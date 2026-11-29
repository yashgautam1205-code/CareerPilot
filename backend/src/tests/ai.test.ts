import './setup.js';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import request from 'supertest';
import { app } from '../app.js';
import { getPrismaClient } from '../config/database.js';
import { setOpenRouterClientForTesting } from '../services/openrouter.js';

const prisma = getPrismaClient();
if (!prisma) throw new Error('AI tests require DATABASE_URL.');

const password = 'Test-only-password-9';
const createdEmails: string[] = [];

function installOpenRouterResponse(text: string, finishReason: 'stop' | 'length' = 'stop'): void {
  setOpenRouterClientForTesting({
    chat: {
      completions: {
        create: async () => ({
          id: 'test-completion-id',
          created: Math.floor(Date.now() / 1000),
          model: 'openai/gpt-oss-20b:free',
          object: 'chat.completion',
          choices: [{ index: 0, message: { content: text, role: 'assistant' }, finish_reason: finishReason, logprobs: null }],
        }),
      },
    },
  });
}

async function registerStudent(firstName: string): Promise<{ token: string; email: string }> {
  const email = `ai-${firstName.toLowerCase()}-${randomUUID()}@example.test`;
  createdEmails.push(email);
  const response = await request(app)
    .post('/api/v1/auth/register')
    .send({ email, password, firstName, lastName: 'Student' });
  assert.equal(response.status, 201);
  return { token: response.body.data.accessToken as string, email };
}

test.after(async () => {
  if (createdEmails.length) {
    await prisma.user.deleteMany({ where: { email: { in: createdEmails } } });
  }
});

test('Phase 3: career discovery, compare and interests', async () => {
  const { token } = await registerStudent('Career');

  const recommend = await request(app)
    .post('/api/v1/careers/recommendations')
    .set('Authorization', `Bearer ${token}`)
    .send({ interests: ['data'] });
  assert.equal(recommend.status, 201);
  const recommendations = recommend.body.data.recommendations as Array<{ id: string; careerSlug: string; compatibilityScore: number }>;
  assert.ok(recommendations.length >= 1);
  assert.ok(recommendations.every((item) => typeof item.compatibilityScore === 'number'));

  const list = await request(app).get('/api/v1/careers/recommendations').set('Authorization', `Bearer ${token}`);
  assert.equal(list.status, 200);
  assert.ok(list.body.data.recommendations.length >= 1);

  const detail = await request(app)
    .get(`/api/v1/careers/${recommendations[0].id}`)
    .set('Authorization', `Bearer ${token}`);
  assert.equal(detail.status, 200);

  const slugs = [...new Set(recommendations.map((item) => item.careerSlug))].slice(0, 2);
  if (slugs.length >= 2) {
    const compare = await request(app)
      .post('/api/v1/careers/compare')
      .set('Authorization', `Bearer ${token}`)
      .send({ careerSlugs: slugs });
    assert.equal(compare.status, 200);
  }

  const save = await request(app)
    .post('/api/v1/careers/interests')
    .set('Authorization', `Bearer ${token}`)
    .send({ careerTitle: 'AI / ML Engineer', careerSlug: 'ai-ml-engineer' });
  assert.equal(save.status, 201);

  const interests = await request(app).get('/api/v1/careers/interests').set('Authorization', `Bearer ${token}`);
  assert.equal(interests.status, 200);
  assert.ok(interests.body.data.interests.length >= 1);

  const previousMock = process.env.AI_TEST_MOCK;
  process.env.AI_TEST_MOCK = 'false';
  setOpenRouterClientForTesting({
    chat: {
      completions: {
        create: async () => {
          const error = new Error('Quota exhausted for this model.') as Error & { status: number; error: unknown };
          error.status = 429;
          error.error = { error: {
            code: 429,
            status: 'rate_limit_exceeded',
            message: 'Quota exhausted for this model.',
            details: [{ reason: 'QUOTA_EXHAUSTED' }],
          } };
          throw error;
        },
      },
    },
  });

  try {
    const response = await request(app)
      .post('/api/v1/careers/recommendations')
      .set('Authorization', `Bearer ${token}`)
      .send({ interests: ['data'] });
    assert.equal(response.status, 429);
    assert.equal(response.body.success, false);
    assert.equal(response.body.error.code, 'AI_QUOTA_EXHAUSTED');
    assert.match(response.body.message, /quota.*exhausted/i);
    assert.equal(response.body.data, undefined);
  } finally {
    setOpenRouterClientForTesting(undefined);
    if (previousMock === undefined) delete process.env.AI_TEST_MOCK;
    else process.env.AI_TEST_MOCK = previousMock;
  }
});

test('Phase 4: assessment generation, submission and ownership', async () => {
  const { token } = await registerStudent('Assess');
  const other = await registerStudent('Other');

  const categories = await request(app).get('/api/v1/assessments/categories').set('Authorization', `Bearer ${token}`);
  assert.equal(categories.status, 200);
  assert.ok(categories.body.data.categories.length > 0);

  const generate = await request(app)
    .post('/api/v1/assessments/generate')
    .set('Authorization', `Bearer ${token}`)
    .send({ category: 'Programming fundamentals', difficulty: 'BEGINNER', questionCount: 3 });
  assert.equal(generate.status, 201);
  const assessment = generate.body.data.assessment as { id: string; questions: Array<{ id: string; correctOption?: string }> };
  assert.ok(assessment.questions.length >= 1);
  assert.ok(assessment.questions.every((question) => question.correctOption === undefined), 'Answers must not be exposed.');

  const forbidden = await request(app)
    .get(`/api/v1/assessments/${assessment.id}`)
    .set('Authorization', `Bearer ${other.token}`);
  assert.equal(forbidden.status, 404);

  const submit = await request(app)
    .post(`/api/v1/assessments/${assessment.id}/submit`)
    .set('Authorization', `Bearer ${token}`)
    .send({ answers: assessment.questions.map((question) => ({ questionId: question.id, option: 'A' })) });
  assert.equal(submit.status, 200);
  const result = submit.body.data.result as { score: number; totalQuestions: number };
  assert.equal(result.totalQuestions, assessment.questions.length);
  assert.ok(result.score >= 0 && result.score <= 100);
  assert.ok(Array.isArray(submit.body.data.result.difficultyPerformance));

  const history = await request(app).get('/api/v1/assessments/history').set('Authorization', `Bearer ${token}`);
  assert.equal(history.status, 200);
  assert.ok(history.body.data.results.length >= 1);

  const resultGet = await request(app)
    .get(`/api/v1/assessments/results/${submit.body.data.result.id}`)
    .set('Authorization', `Bearer ${token}`);
  assert.equal(resultGet.status, 200);
});

test('Phase 5: skill-gap analysis and refresh', async () => {
  const { token } = await registerStudent('Gap');

  const analyze = await request(app)
    .post('/api/v1/skill-gaps/analyze')
    .set('Authorization', `Bearer ${token}`)
    .send({ careerTitle: 'AI / ML Engineer' });
  assert.equal(analyze.status, 201);
  const report = analyze.body.data.report as { id: string; overallReadiness: number; gaps: unknown[] };
  assert.ok(report.gaps.length >= 1);

  const list = await request(app).get('/api/v1/skill-gaps').set('Authorization', `Bearer ${token}`);
  assert.equal(list.status, 200);

  const refresh = await request(app)
    .post('/api/v1/skill-gaps/refresh')
    .set('Authorization', `Bearer ${token}`)
    .send({ skillGapId: report.id });
  assert.equal(refresh.status, 201);

  const html = await prisma.skill.findUniqueOrThrow({ where: { slug: 'html' } });
  const css = await prisma.skill.findUniqueOrThrow({ where: { slug: 'css' } });
  const javascript = await prisma.skill.findUniqueOrThrow({ where: { slug: 'javascript' } });
  const gapProfile = await request(app).patch('/api/v1/profile')
    .set('Authorization', `Bearer ${token}`)
    .send({ targetCareer: 'Full Stack Developer', experienceLevel: 'BEGINNER', skills: [
      { skillId: html.id, proficiency: 2 }, { skillId: css.id, proficiency: 2 }, { skillId: javascript.id, proficiency: 2 },
    ] });
  assert.equal(gapProfile.status, 200);

  const previousMock = process.env.AI_TEST_MOCK;
  process.env.AI_TEST_MOCK = 'false';
  installOpenRouterResponse(JSON.stringify({
      summary: 'The model returned only two of the verified requirements for this career path.',
      gaps: [
        { skillName: 'React', requiredProficiency: 3, reason: 'React is a core frontend framework used to build user interfaces.', resources: ['Build a small React app.'] },
        { skillName: 'Backend development', requiredProficiency: 2, reason: 'Backend development is required to build server side application logic.', resources: ['Build a small REST service.'] },
      ],
  }));

  try {
    const omission = await request(app).post('/api/v1/skill-gaps/analyze')
      .set('Authorization', `Bearer ${token}`).send({ careerTitle: 'Full Stack Developer' });
    assert.equal(omission.status, 201, 'omitted requirements must be completed from the catalog');
    const gaps = omission.body.data.report.gaps as Array<{ skillName: string; currentProficiency: number }>;
    const names = new Set(gaps.map((gap) => gap.skillName.toLowerCase()));
    for (const name of ['react', 'backend development', 'rest apis', 'databases', 'git', 'sql', 'typescript', 'css', 'html', 'javascript']) {
      assert.ok(names.has(name), `expected gap for ${name}`);
    }
    assert.ok(gaps.some((gap) => gap.currentProficiency === 2), 'recorded proficiency must be preserved');
} finally {
    setOpenRouterClientForTesting(undefined);
    if (previousMock === undefined) delete process.env.AI_TEST_MOCK;
    else process.env.AI_TEST_MOCK = previousMock;
  }
});

test('Phase 6: roadmap generation and task management', async () => {
  const { token } = await registerStudent('Roadmap');

  const generate = await request(app)
    .post('/api/v1/roadmaps/generate')
    .set('Authorization', `Bearer ${token}`)
    .send({ careerTitle: 'Data Scientist', durationWeeks: 4 });
  assert.equal(generate.status, 201);
  const roadmap = generate.body.data.roadmap as { id: string; tasks: Array<{ id: string }> };
  assert.ok(roadmap.tasks.length >= 1);

  const taskId = roadmap.tasks[0].id;
  const done = await request(app)
    .patch(`/api/v1/roadmaps/tasks/${taskId}`)
    .set('Authorization', `Bearer ${token}`)
    .send({ status: 'DONE' });
  assert.equal(done.status, 200);
  assert.equal(done.body.data.task.status, 'DONE');

  const pause = await request(app).post(`/api/v1/roadmaps/${roadmap.id}/pause`).set('Authorization', `Bearer ${token}`);
  assert.equal(pause.status, 200);
  assert.equal(pause.body.data.roadmap.status, 'PAUSED');

  const resume = await request(app).post(`/api/v1/roadmaps/${roadmap.id}/resume`).set('Authorization', `Bearer ${token}`);
  assert.equal(resume.status, 200);
  assert.equal(resume.body.data.roadmap.status, 'ACTIVE');

  const list = await request(app).get('/api/v1/roadmaps').set('Authorization', `Bearer ${token}`);
  assert.equal(list.status, 200);
});

test('Phase 7: project recommendations and lifecycle', async () => {
  const { token } = await registerStudent('Project');

  const recommend = await request(app)
    .post('/api/v1/projects/recommend')
    .set('Authorization', `Bearer ${token}`)
    .send({ careerTitle: 'Full Stack Developer', difficulty: 'BEGINNER', count: 2 });
  assert.equal(recommend.status, 201);
  const projects = recommend.body.data.projects as Array<{ id: string }>;
  assert.ok(projects.length >= 1);

  const start = await request(app)
    .post(`/api/v1/projects/${projects[0].id}/start`)
    .set('Authorization', `Bearer ${token}`);
  assert.equal(start.status, 201);
  const project = start.body.data.project as { id: string };

  const progress = await request(app)
    .patch(`/api/v1/projects/${project.id}/progress`)
    .set('Authorization', `Bearer ${token}`)
    .send({ progress: 50 });
  assert.equal(progress.status, 200);
  assert.equal(progress.body.data.project.progress, 50);

  const projectOverview = await request(app).get('/api/v1/progress/overview').set('Authorization', `Bearer ${token}`);
  assert.equal(projectOverview.status, 200);
  assert.equal(projectOverview.body.data.overview.projectsInProgress, 1);
  assert.equal(projectOverview.body.data.overview.projectProgressAverage, 50);

  const complete = await request(app)
    .post(`/api/v1/projects/${project.id}/complete`)
    .set('Authorization', `Bearer ${token}`);
  assert.equal(complete.status, 200);
  assert.equal(complete.body.data.project.status, 'COMPLETED');
  const completedOverview = await request(app).get('/api/v1/progress/overview').set('Authorization', `Bearer ${token}`);
  assert.equal(completedOverview.body.data.overview.projectsCompleted, 1);
  assert.equal(completedOverview.body.data.overview.projectsInProgress, 0);

  const list = await request(app).get('/api/v1/projects').set('Authorization', `Bearer ${token}`);
  assert.equal(list.status, 200);
  assert.ok(list.body.data.projects.length >= 1);
});

test('Phase 8: progress metrics come from real records', async () => {
  const { token } = await registerStudent('Progress');

  const overview = await request(app).get('/api/v1/progress/overview').set('Authorization', `Bearer ${token}`);
  assert.equal(overview.status, 200);
  assert.equal(overview.body.data.overview.skillsAcquired, 0);
  assert.equal(overview.body.data.overview.assessmentsCompleted, 0);

  const activity = await request(app).get('/api/v1/progress/activity').set('Authorization', `Bearer ${token}`);
  assert.equal(activity.status, 200);

  const skills = await request(app).get('/api/v1/progress/skills').set('Authorization', `Bearer ${token}`);
  assert.equal(skills.status, 200);

  const trends = await request(app).get('/api/v1/progress/trends').set('Authorization', `Bearer ${token}`);
  assert.equal(trends.status, 200);

  const achievements = await request(app).get('/api/v1/progress/achievements').set('Authorization', `Bearer ${token}`);
  assert.equal(achievements.status, 200);
  assert.ok(Array.isArray(achievements.body.data.achievements));
});

test('Phase 9: mentor chat and interview preparation', async () => {
  const { token } = await registerStudent('Mentor');

  const chat = await request(app)
    .post('/api/v1/mentor/chat')
    .set('Authorization', `Bearer ${token}`)
    .send({ message: 'What should I focus on this week?' });
  assert.equal(chat.status, 201);
  const conversationId = chat.body.data.conversationId as string;
  assert.equal(typeof chat.body.data.reply, 'string');

  const longerQuestion = 'I am learning data analysis and want a practical next step. '.repeat(35);
  const followup = await request(app)
    .post('/api/v1/mentor/chat')
    .set('Authorization', `Bearer ${token}`)
    .send({ message: longerQuestion, conversationId });
  assert.equal(followup.status, 201);
  assert.equal(followup.body.data.conversationId, conversationId);

  const conversations = await request(app).get('/api/v1/mentor/conversations').set('Authorization', `Bearer ${token}`);
  assert.equal(conversations.status, 200);
  assert.ok(conversations.body.data.conversations.length >= 1);

  const conversation = await request(app)
    .get(`/api/v1/mentor/conversations/${conversationId}`)
    .set('Authorization', `Bearer ${token}`);
  assert.equal(conversation.status, 200);
  assert.equal(conversation.body.data.conversation.messages.length, 4);
  assert.equal(conversation.body.data.conversation.messages[2].content, longerQuestion.trim());

  const categories = await request(app).get('/api/v1/interviews/categories').set('Authorization', `Bearer ${token}`);
  assert.equal(categories.status, 200);

  const start = await request(app)
    .post('/api/v1/interviews/start')
    .set('Authorization', `Bearer ${token}`)
    .send({ category: 'Programming', difficulty: 'BEGINNER', questionCount: 2 });
  assert.equal(start.status, 201);
  const session = start.body.data.session as { id: string; questions: Array<{ id: string }> };
  assert.ok(session.questions.length >= 1);

  const answer = await request(app)
    .post(`/api/v1/interviews/${session.id}/answer`)
    .set('Authorization', `Bearer ${token}`)
    .send({ questionId: session.questions[0].id, answer: 'A clear, structured answer with an example.' });
  assert.equal(answer.status, 201);

  const evaluate = await request(app)
    .post(`/api/v1/interviews/${session.id}/evaluate`)
    .set('Authorization', `Bearer ${token}`);
  assert.equal(evaluate.status, 200);
  assert.equal(evaluate.body.data.session.status, 'COMPLETED');
  assert.ok(evaluate.body.data.session.answers[0].feedback);

  const history = await request(app).get('/api/v1/interviews/history').set('Authorization', `Bearer ${token}`);
  assert.equal(history.status, 200);
  assert.ok(history.body.data.sessions.length >= 1);

  const del = await request(app)
    .delete(`/api/v1/mentor/conversations/${conversationId}`)
    .set('Authorization', `Bearer ${token}`);
  assert.equal(del.status, 200);
});

test('Mentor does not persist an incomplete assistant response', async () => {
  const { token } = await registerStudent('IncompleteMentor');
  const previousMock = process.env.AI_TEST_MOCK;
  process.env.AI_TEST_MOCK = 'false';
  installOpenRouterResponse('A deliberately truncated answer', 'length');

  try {
    const response = await request(app)
      .post('/api/v1/mentor/chat')
      .set('Authorization', `Bearer ${token}`)
      .send({ message: 'What should I focus on?' });
    assert.equal(response.status, 502);
    assert.equal(response.body.error.code, 'AI_TOKEN_LIMIT');
    assert.match(response.body.message, /response limit before finishing/i);

    const conversations = await request(app)
      .get('/api/v1/mentor/conversations')
      .set('Authorization', `Bearer ${token}`);
    assert.equal(conversations.status, 200);
    assert.equal(conversations.body.data.conversations.length, 0);
  } finally {
    setOpenRouterClientForTesting(undefined);
    if (previousMock === undefined) delete process.env.AI_TEST_MOCK;
    else process.env.AI_TEST_MOCK = previousMock;
  }
});

test('official sample scenarios complete using seeded catalogs and test-only AI fixtures', async () => {
  const getSkill = async (slug: string) => prisma.skill.findUniqueOrThrow({ where: { slug } });
  const [python, mathematics, html, css, javascript] = await Promise.all([
    getSkill('python'), getSkill('basic-mathematics'), getSkill('html'), getSkill('css'), getSkill('javascript'),
  ]);

  const sampleStudent = await registerStudent('SampleCareer');
  const careerProfile = await request(app).patch('/api/v1/profile')
    .set('Authorization', `Bearer ${sampleStudent.token}`)
    .send({
      educationLevel: 'UNDERGRADUATE', degreeProgram: 'B.Tech Computer Science', branch: 'Computer Science',
      semester: 3, institution: 'Sample College', experienceLevel: 'BEGINNER', targetCareer: null,
      technicalInterests: ['AI', 'Problem Solving'],
      skills: [{ skillId: python.id, proficiency: 1 }, { skillId: mathematics.id, proficiency: 1 }],
    });
  assert.equal(careerProfile.status, 200);
  const careerRecommendations = await request(app).post('/api/v1/careers/recommendations')
    .set('Authorization', `Bearer ${sampleStudent.token}`).send({});
  assert.equal(careerRecommendations.status, 201);
  const careerSlugs = careerRecommendations.body.data.recommendations.map((item: { careerSlug: string }) => item.careerSlug);
  assert.ok(careerSlugs.includes('ai-ml-engineer'));
  assert.ok(careerSlugs.includes('data-scientist'));
  assert.ok(careerRecommendations.body.data.recommendations.every((item: {
    whySuits: string; compatibilityScore: number; description: string; learningDirection: string;
    nextSteps: string[]; requiredTechnicalSkills: string[];
  }) => item.whySuits.length > 0 && item.compatibilityScore >= 0 && item.compatibilityScore <= 100
    && item.description.length > 0 && item.learningDirection.length > 0 && item.nextSteps.length > 0
    && item.requiredTechnicalSkills.length > 0));
  const aiMlRecommendation = careerRecommendations.body.data.recommendations.find((item: { careerSlug: string }) => item.careerSlug === 'ai-ml-engineer');
  const aiMlSkills = new Set(aiMlRecommendation.requiredTechnicalSkills.map((skill: string) => skill.toLowerCase()));
  for (const skill of ['python', 'basic mathematics', 'statistics', 'linear algebra', 'machine learning fundamentals']) {
    assert.ok(aiMlSkills.has(skill));
  }
  const comparison = await request(app).post('/api/v1/careers/compare')
    .set('Authorization', `Bearer ${sampleStudent.token}`)
    .send({ careerSlugs: ['ai-ml-engineer', 'data-scientist'] });
  assert.equal(comparison.status, 200);

  const gapProfile = await request(app).patch('/api/v1/profile')
    .set('Authorization', `Bearer ${sampleStudent.token}`)
    .send({
      targetCareer: 'Full Stack Developer', experienceLevel: 'BEGINNER',
      skills: [{ skillId: html.id, proficiency: 1 }, { skillId: css.id, proficiency: 1 }, { skillId: javascript.id, proficiency: 1 }],
    });
  assert.equal(gapProfile.status, 200);
  const gapResponse = await request(app).post('/api/v1/skill-gaps/analyze')
    .set('Authorization', `Bearer ${sampleStudent.token}`).send({ careerTitle: 'Full Stack Developer' });
  assert.equal(gapResponse.status, 201);
  const gapNames = new Set((gapResponse.body.data.report.gaps as Array<{ skillName: string }>).map((gap) => gap.skillName.toLowerCase()));
  for (const name of ['react', 'backend development', 'rest apis', 'databases', 'git']) assert.ok(gapNames.has(name));
  assert.ok((gapResponse.body.data.report.gaps as Array<{ currentProficiency: number }>).some((gap) => gap.currentProficiency === 1));
  const fullStackRoadmap = await request(app).post('/api/v1/roadmaps/generate')
    .set('Authorization', `Bearer ${sampleStudent.token}`)
    .send({ careerTitle: 'Full Stack Developer', durationWeeks: 8 });
  assert.equal(fullStackRoadmap.status, 201);
  assert.deepEqual(new Set((fullStackRoadmap.body.data.roadmap.tasks as Array<{ week: number }>).map((task) => task.week)),
    new Set(Array.from({ length: 8 }, (_, index) => index + 1)));

  const roadmapProfile = await request(app).patch('/api/v1/profile')
    .set('Authorization', `Bearer ${sampleStudent.token}`)
    .send({ targetCareer: 'AI / ML Engineer', learningHoursPerWeek: 10, skills: [
      { skillId: python.id, proficiency: 1 }, { skillId: mathematics.id, proficiency: 1 },
    ] });
  assert.equal(roadmapProfile.status, 200);
  const roadmapResponse = await request(app).post('/api/v1/roadmaps/generate')
    .set('Authorization', `Bearer ${sampleStudent.token}`)
    .send({ careerTitle: 'AI / ML Engineer', durationWeeks: 12, studyHoursPerWeek: 10 });
  assert.equal(roadmapResponse.status, 201);
  const roadmap = roadmapResponse.body.data.roadmap as { id: string; tasks: Array<{ id: string; week: number }> };
  assert.deepEqual(new Set(roadmap.tasks.map((task) => task.week)), new Set(Array.from({ length: 12 }, (_, index) => index + 1)));
  const taskDone = await request(app).patch(`/api/v1/roadmaps/tasks/${roadmap.tasks[0].id}`)
    .set('Authorization', `Bearer ${sampleStudent.token}`).send({ status: 'DONE' });
  assert.equal(taskDone.status, 200);
  assert.equal(taskDone.body.data.task.status, 'DONE');
});