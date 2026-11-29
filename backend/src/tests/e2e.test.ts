import './setup.js';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import request from 'supertest';
import { app } from '../app.js';
import { getPrismaClient } from '../config/database.js';

const prisma = getPrismaClient();
if (!prisma) throw new Error('E2E tests require DATABASE_URL.');

const password = 'Test-only-password-9';

test('end-to-end student workflow', async () => {
  const email = `e2e-${randomUUID()}@example.test`;
  const agent = request.agent(app);
  try {
    // Register
    const reg = await agent.post('/api/v1/auth/register').send({ email, password, firstName: 'E2E', lastName: 'Student' });
    assert.equal(reg.status, 201);
    const token = reg.body.data.accessToken as string;
    const auth = (r: request.Test) => r.set('Authorization', `Bearer ${token}`);

    // Invalid login
    const badLogin = await request(app).post('/api/v1/auth/login').send({ email, password: 'Wrong-password-9' });
    assert.equal(badLogin.status, 401);

    // Unauthorized
    const unauthorized = await request(app).get('/api/v1/progress/overview');
    assert.equal(unauthorized.status, 401);

    // Complete profile (add a skill)
    const skills = await auth(request(app).get('/api/v1/skills'));
    const skill = skills.body.data.skills[0];
    const profile = await auth(agent.patch('/api/v1/profile')).send({ branch: 'Computer Science', semester: 3, skills: [{ skillId: skill.id, proficiency: 2 }] });
    assert.equal(profile.status, 200);

    // Discover careers
    const careers = await auth(agent.post('/api/v1/careers/recommendations')).send({});
    assert.equal(careers.status, 201);
    assert.ok(careers.body.data.recommendations.length >= 1);

    // Take assessment
    const gen = await auth(agent.post('/api/v1/assessments/generate')).send({ category: 'Programming fundamentals', difficulty: 'BEGINNER', questionCount: 3 });
    assert.equal(gen.status, 201);
    const assessment = gen.body.data.assessment;
    const submit = await auth(agent.post(`/api/v1/assessments/${assessment.id}/submit`)).send({ answers: assessment.questions.map((q: { id: string }) => ({ questionId: q.id, option: 'A' })) });
    assert.equal(submit.status, 200);

    // Skill-gap
    const gap = await auth(agent.post('/api/v1/skill-gaps/analyze')).send({ careerTitle: 'AI / ML Engineer' });
    assert.equal(gap.status, 201);
    assert.ok(gap.body.data.report.gaps.length >= 1);

    // Roadmap + complete a task
    const roadmap = await auth(agent.post('/api/v1/roadmaps/generate')).send({ careerTitle: 'AI / ML Engineer', durationWeeks: 4 });
    assert.equal(roadmap.status, 201);
    const taskId = roadmap.body.data.roadmap.tasks[0].id;
    const taskDone = await auth(agent.patch(`/api/v1/roadmaps/tasks/${taskId}`)).send({ status: 'DONE' });
    assert.equal(taskDone.status, 200);

    // Project lifecycle
    const proj = await auth(agent.post('/api/v1/projects/recommend')).send({ careerTitle: 'AI / ML Engineer', difficulty: 'BEGINNER', count: 2 });
    assert.equal(proj.status, 201);
    const recId = proj.body.data.projects[0].id;
    const started = await auth(agent.post(`/api/v1/projects/${recId}/start`));
    assert.equal(started.status, 201);
    const projectId = started.body.data.project.id;
    await auth(agent.patch(`/api/v1/projects/${projectId}/progress`)).send({ progress: 50 });
    const completed = await auth(agent.post(`/api/v1/projects/${projectId}/complete`));
    assert.equal(completed.status, 200);

    // Mentor chat
    const chat = await auth(agent.post('/api/v1/mentor/chat')).send({ message: 'What should I focus on?' });
    assert.equal(chat.status, 201);
    assert.equal(typeof chat.body.data.reply, 'string');

    // Interview
    const interview = await auth(agent.post('/api/v1/interviews/start')).send({ category: 'Programming', difficulty: 'BEGINNER', questionCount: 2 });
    assert.equal(interview.status, 201);
    const session = interview.body.data.session;
    for (const q of session.questions) {
      await auth(agent.post(`/api/v1/interviews/${session.id}/answer`)).send({ questionId: q.id, answer: 'A structured answer with an example.' });
    }
    const evaluation = await auth(agent.post(`/api/v1/interviews/${session.id}/evaluate`));
    assert.equal(evaluation.status, 200);
    assert.equal(evaluation.body.data.session.status, 'COMPLETED');

    // Progress reflects real activity
    const overview = await auth(agent.get('/api/v1/progress/overview'));
    assert.equal(overview.status, 200);
    const o = overview.body.data.overview;
    assert.ok(o.skillsAcquired >= 1, 'skills acquired');
    assert.ok(o.assessmentsCompleted >= 1, 'assessments completed');
    assert.ok(o.tasksCompleted >= 1, 'tasks completed');
    assert.ok(o.projectsCompleted >= 1, 'projects completed');

    // Session restore (me) works with the access token
    const me = await auth(agent.get('/api/v1/auth/me'));
    assert.equal(me.status, 200);
    assert.equal(me.body.data.user.email, email);
  } finally {
    await prisma.user.deleteMany({ where: { email } });
  }
});