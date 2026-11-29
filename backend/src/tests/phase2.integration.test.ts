import './setup.js';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import request from 'supertest';
import { app } from '../app.js';
import { getPrismaClient } from '../config/database.js';
import { env } from '../config/env.js';

const prisma = getPrismaClient();
if (!prisma) throw new Error('Integration tests require DATABASE_URL.');

const origin = env.frontendOrigin;

test('Phase 1 health endpoints remain available', async () => {
  const health = await request(app).get('/api/v1/health');
  assert.equal(health.status, 200);
  assert.equal(health.body.data.status, 'healthy');

  const databaseHealth = await request(app).get('/api/v1/health/database');
  assert.equal(databaseHealth.status, 200);
  assert.equal(databaseHealth.body.data.connected, true);
  assert.equal(databaseHealth.body.data.status, 'healthy');
});

test('registration, authentication, profile updates and refresh revocation', async () => {
  const email = `phase2-${randomUUID()}@example.test`;
  const password = 'Test-only-password-9';
  const agent = request.agent(app);

  try {
    const invalidRegistration = await agent
      .post('/api/v1/auth/register')
      .send({ email, password: 'short', firstName: 'Test', lastName: 'Student' });
    assert.equal(invalidRegistration.status, 400);

    const registration = await agent
      .post('/api/v1/auth/register')
      .send({ email, password, firstName: 'Test', lastName: 'Student' });
    assert.equal(registration.status, 201);
    assert.equal(typeof registration.body.data.accessToken, 'string');
    assert.equal(registration.body.data.user.email, email);
    assert.equal('passwordHash' in registration.body.data.user, false);

    const rawCookies: unknown = registration.headers['set-cookie'];
    const cookies = Array.isArray(rawCookies)
      ? rawCookies.filter((cookie): cookie is string => typeof cookie === 'string')
      : typeof rawCookies === 'string'
        ? [rawCookies]
        : [];
    const refreshCookie = cookies.find((cookie) => cookie.startsWith('careerpilot_refresh='));
    assert.ok(typeof refreshCookie === 'string', 'Refresh cookie must be set.');
    assert.ok(refreshCookie.toLowerCase().includes('httponly'), 'Refresh cookie must be HttpOnly.');

    const accessToken = registration.body.data.accessToken as string;
    const skillsResponse = await request(app).get('/api/v1/skills');
    assert.equal(skillsResponse.status, 200);
    assert.ok(skillsResponse.body.data.skills.length > 0);

    const careerPathsResponse = await request(app).get('/api/v1/career-paths');
    assert.equal(careerPathsResponse.status, 200);
    assert.ok(careerPathsResponse.body.data.careerPaths.length > 0);

    const unauthorized = await request(app).get('/api/v1/auth/me');
    assert.equal(unauthorized.status, 401);

    const currentUser = await agent
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${accessToken}`);
    assert.equal(currentUser.status, 200);
    assert.equal(currentUser.body.data.user.profile.firstName, 'Test');

    const duplicate = await agent
      .post('/api/v1/auth/register')
      .send({ email, password, firstName: 'Test', lastName: 'Student' });
    assert.equal(duplicate.status, 409);

    const badLogin = await agent
      .post('/api/v1/auth/login')
      .send({ email, password: 'Incorrect-password-9' });
    assert.equal(badLogin.status, 401);

    const validLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ email, password });
    assert.equal(validLogin.status, 200);
    assert.equal(validLogin.body.data.user.email, email);

    const [skill, careerPath] = await Promise.all([
      prisma.skill.findFirstOrThrow(),
      prisma.careerPath.findFirstOrThrow({ where: { isActive: true } }),
    ]);

    const updatedProfile = await agent
      .patch('/api/v1/profile')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({
        institution: 'Test University',
        branch: 'Computer Science',
        semester: 3,
        technicalInterests: ['Data analysis'],
        skills: [{ skillId: skill.id, proficiency: 2 }],
        careerInterestIds: [careerPath.id],
      });
    assert.equal(updatedProfile.status, 200);
    assert.equal(updatedProfile.body.data.profile.institution, 'Test University');
    assert.equal(updatedProfile.body.data.profile.skills[0].skill.id, skill.id);
    assert.equal(updatedProfile.body.data.profile.careerInterests[0].careerPath.id, careerPath.id);

    const fetchedProfile = await agent
      .get('/api/v1/profile')
      .set('Authorization', `Bearer ${accessToken}`);
    assert.equal(fetchedProfile.status, 200);
    assert.equal(fetchedProfile.body.data.profile.branch, 'Computer Science');

    const unassessedSkill = await agent
      .patch('/api/v1/profile')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ skills: [{ skillId: skill.id, proficiency: 0 }] });
    assert.equal(unassessedSkill.status, 200);
    const progressOverview = await agent
      .get('/api/v1/progress/overview')
      .set('Authorization', `Bearer ${accessToken}`);
    assert.equal(progressOverview.status, 200);
    assert.equal(progressOverview.body.data.overview.skillsAcquired, 0);
    const recordedSkills = await agent
      .get('/api/v1/progress/skills')
      .set('Authorization', `Bearer ${accessToken}`);
    assert.deepEqual(recordedSkills.body.data.skills, []);

    const createdGoal = await agent
      .post('/api/v1/profile/learning-goals')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ title: 'Complete an introductory course', targetDate: '2027-01-15' });
    assert.equal(createdGoal.status, 201);

    const goalId = createdGoal.body.data.goal.id as string;
    const updatedGoal = await agent
      .patch(`/api/v1/profile/learning-goals/${goalId}`)
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ status: 'COMPLETED' });
    assert.equal(updatedGoal.status, 200);
    assert.equal(updatedGoal.body.data.goal.status, 'COMPLETED');

    const refreshed = await agent.post('/api/v1/auth/refresh').set('Origin', origin);
    assert.equal(refreshed.status, 200);
    const refreshedToken = refreshed.body.data.accessToken as string;
    assert.ok(refreshedToken !== accessToken, 'Refresh must issue a new access token.');

    const oldRefresh = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Origin', origin)
      .set('Cookie', refreshCookie.split(';')[0]);
    assert.equal(oldRefresh.status, 401);

    const deletedGoal = await agent
      .delete(`/api/v1/profile/learning-goals/${goalId}`)
      .set('Authorization', `Bearer ${refreshedToken}`);
    assert.equal(deletedGoal.status, 200);

    const logout = await agent.post('/api/v1/auth/logout').set('Origin', origin);
    assert.equal(logout.status, 200);
    const revokedRefresh = await agent.post('/api/v1/auth/refresh').set('Origin', origin);
    assert.equal(revokedRefresh.status, 401);

    const revokedAccess = await agent
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${refreshedToken}`);
    assert.equal(revokedAccess.status, 401);
  } finally {
    await prisma.user.deleteMany({ where: { email } });
  }
});

test('registration onboarding details are validated and persisted on the student profile', async () => {
  const email = `onboarding-${randomUUID()}@example.test`;
  const [python, aiCareer] = await Promise.all([
    prisma.skill.findUniqueOrThrow({ where: { slug: 'python' } }),
    prisma.careerPath.findUniqueOrThrow({ where: { slug: 'ai-ml-engineer' } }),
  ]);

  try {
    const registration = await request(app)
      .post('/api/v1/auth/register')
      .send({
        email,
        password: 'Test-only-password-9',
        firstName: 'Sample',
        lastName: 'Student',
        institution: 'Sample Institute',
        degreeProgram: 'B.Tech Computer Science',
        branch: 'Computer Science',
        educationLevel: 'UNDERGRADUATE',
        semester: 3,
        graduationYear: 2029,
        experienceLevel: 'BEGINNER',
        targetCareer: 'AI / ML Engineer',
        learningHoursPerWeek: 10,
        technicalInterests: ['AI', 'Problem Solving'],
        skills: [{ skillId: python.id, proficiency: 1 }],
        careerInterestIds: [aiCareer.id],
      });
    assert.equal(registration.status, 201);

    const token = registration.body.data.accessToken as string;
    const profileResponse = await request(app).get('/api/v1/profile').set('Authorization', `Bearer ${token}`);
    assert.equal(profileResponse.status, 200);
    const profile = profileResponse.body.data.profile;
    assert.equal(profile.educationLevel, 'UNDERGRADUATE');
    assert.equal(profile.degreeProgram, 'B.Tech Computer Science');
    assert.equal(profile.branch, 'Computer Science');
    assert.equal(profile.semester, 3);
    assert.equal(profile.institution, 'Sample Institute');
    assert.equal(profile.experienceLevel, 'BEGINNER');
    assert.equal(profile.targetCareer, 'AI / ML Engineer');
    assert.equal(profile.learningHoursPerWeek, 10);
    assert.deepEqual(profile.technicalInterests, ['AI', 'Problem Solving']);
    assert.equal(profile.skills[0].skill.name, 'Python');
    assert.equal(profile.skills[0].proficiency, 1);
    assert.equal(profile.careerInterests[0].careerPath.id, aiCareer.id);

    const updated = await request(app).patch('/api/v1/profile')
      .set('Authorization', `Bearer ${token}`)
      .send({ learningHoursPerWeek: 12, targetCareer: 'Data Scientist' });
    assert.equal(updated.status, 200);
    assert.equal(updated.body.data.profile.learningHoursPerWeek, 12);
    assert.equal(updated.body.data.profile.targetCareer, 'Data Scientist');
  } finally {
    await prisma.user.deleteMany({ where: { email } });
  }
});

test('seed catalog contains the skills needed by the supplied career scenarios', async () => {
  const requiredSlugs = [
    'python', 'basic-mathematics', 'statistics', 'linear-algebra', 'machine-learning', 'machine-learning-fundamentals',
    'html', 'css', 'javascript', 'react', 'backend-development', 'rest-apis', 'databases', 'git',
  ];
  const skills = await prisma.skill.findMany({ where: { slug: { in: requiredSlugs } }, select: { slug: true } });
  assert.deepEqual(new Set(skills.map((skill) => skill.slug)), new Set(requiredSlugs));

  const fullStack = await prisma.careerPath.findUniqueOrThrow({
    where: { slug: 'full-stack-developer' },
    include: { skillRequirements: { include: { skill: { select: { slug: true } } } } },
  });
  const requiredForRole = new Set(fullStack.skillRequirements.map((requirement) => requirement.skill.slug));
  for (const slug of ['react', 'backend-development', 'rest-apis', 'databases', 'git']) assert.ok(requiredForRole.has(slug));
});
