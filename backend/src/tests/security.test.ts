import './setup.js';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import request from 'supertest';
import { SignJWT } from 'jose';
import { app } from '../app.js';
import { getPrismaClient } from '../config/database.js';
import { env } from '../config/env.js';

const prisma = getPrismaClient();
if (!prisma) throw new Error('Security tests require DATABASE_URL.');

const origin = env.frontendOrigin;
const password = 'Test-only-password-9';

function extractRefreshCookie(setCookie: unknown): string {
  const cookies = Array.isArray(setCookie)
    ? setCookie.filter((cookie): cookie is string => typeof cookie === 'string')
    : typeof setCookie === 'string'
      ? [setCookie]
      : [];
  const refresh = cookies.find((cookie) => cookie.startsWith('careerpilot_refresh='));
  assert.ok(typeof refresh === 'string', 'Refresh cookie must be set.');
  return refresh;
}

test('refresh cookie is HttpOnly, SameSite and path-scoped', async () => {
  const email = `sec-cookie-${randomUUID()}@example.test`;
  try {
    const registration = await request(app)
      .post('/api/v1/auth/register')
      .send({ email, password, firstName: 'Sec', lastName: 'Cookie' });
    assert.equal(registration.status, 201);

    const cookie = extractRefreshCookie(registration.headers['set-cookie']);
    const lower = cookie.toLowerCase();
    assert.ok(lower.includes('httponly'), 'Refresh cookie must be HttpOnly.');
    assert.ok(lower.includes('samesite=lax'), 'Refresh cookie must be SameSite=Lax.');
    assert.ok(lower.includes('path=/api/v1/auth'), 'Refresh cookie must be path-scoped.');
    assert.equal('passwordHash' in registration.body.data.user, false);
    assert.equal('password' in registration.body.data.user, false);
    assert.equal('accessToken' in registration.body.data.user, false);
  } finally {
    await prisma.user.deleteMany({ where: { email } });
  }
});

test('cookie-authenticated refresh rejects missing and invalid origins (CSRF)', async () => {
  const email = `sec-origin-${randomUUID()}@example.test`;
  try {
    const registration = await request(app)
      .post('/api/v1/auth/register')
      .send({ email, password, firstName: 'Sec', lastName: 'Origin' });
    assert.equal(registration.status, 201);
    const cookie = extractRefreshCookie(registration.headers['set-cookie']);

    const missingOrigin = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', cookie);
    assert.equal(missingOrigin.status, 403);
    assert.equal(missingOrigin.body.error.code, 'UNTRUSTED_ORIGIN');

    const evilOrigin = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Origin', 'http://evil.example')
      .set('Cookie', cookie);
    assert.equal(evilOrigin.status, 403);

    const trustedOrigin = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Origin', origin)
      .set('Cookie', cookie);
    assert.equal(trustedOrigin.status, 200);
  } finally {
    await prisma.user.deleteMany({ where: { email } });
  }
});

test('logout requires a trusted origin', async () => {
  const email = `sec-logout-${randomUUID()}@example.test`;
  try {
    const registration = await request(app)
      .post('/api/v1/auth/register')
      .send({ email, password, firstName: 'Sec', lastName: 'Logout' });
    const cookie = extractRefreshCookie(registration.headers['set-cookie']);

    const noOrigin = await request(app).post('/api/v1/auth/logout').set('Cookie', cookie);
    assert.equal(noOrigin.status, 403);

    const ok = await request(app).post('/api/v1/auth/logout').set('Origin', origin).set('Cookie', cookie);
    assert.equal(ok.status, 200);
    assert.equal(ok.body.data.loggedOut, true);
  } finally {
    await prisma.user.deleteMany({ where: { email } });
  }
});

test('expired access token is rejected', async () => {
  const secret = env.jwtAccessSecret;
  assert.ok(secret, 'JWT_ACCESS_SECRET must be configured for this test.');
  const expired = await new SignJWT({})
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(randomUUID())
    .setIssuer('careerpilot-ai-api')
    .setAudience('careerpilot-ai-client')
    .setJti(randomUUID())
    .setIssuedAt(Math.floor(Date.now() / 1000) - 3600)
    .setExpirationTime(Math.floor(Date.now() / 1000) - 1800)
    .sign(new TextEncoder().encode(secret));

  const response = await request(app)
    .get('/api/v1/auth/me')
    .set('Authorization', `Bearer ${expired}`);
  assert.equal(response.status, 401);
  assert.equal(response.body.error.code, 'INVALID_ACCESS_TOKEN');
});

test('missing access token is rejected on protected endpoints', async () => {
  const response = await request(app).get('/api/v1/profile');
  assert.equal(response.status, 401);
  assert.equal(response.body.error.code, 'AUTHENTICATION_REQUIRED');
});

test('user ownership is enforced for learning goals', async () => {
  const emailA = `sec-owner-a-${randomUUID()}@example.test`;
  const emailB = `sec-owner-b-${randomUUID()}@example.test`;
  try {
    const regA = await request(app).post('/api/v1/auth/register')
      .send({ email: emailA, password, firstName: 'Owner', lastName: 'A' });
    const tokenA = regA.body.data.accessToken as string;
    const regB = await request(app).post('/api/v1/auth/register')
      .send({ email: emailB, password, firstName: 'Owner', lastName: 'B' });
    const tokenB = regB.body.data.accessToken as string;

    const created = await request(app)
      .post('/api/v1/profile/learning-goals')
      .set('Authorization', `Bearer ${tokenB}`)
      .send({ title: 'Owner B private goal' });
    assert.equal(created.status, 201);
    const goalId = created.body.data.goal.id as string;

    const crossUpdate = await request(app)
      .patch(`/api/v1/profile/learning-goals/${goalId}`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ status: 'COMPLETED' });
    assert.equal(crossUpdate.status, 404);
    assert.equal(crossUpdate.body.error.code, 'GOAL_NOT_FOUND');

    const crossDelete = await request(app)
      .delete(`/api/v1/profile/learning-goals/${goalId}`)
      .set('Authorization', `Bearer ${tokenA}`);
    assert.equal(crossDelete.status, 404);

    const ownProfile = await request(app)
      .get('/api/v1/profile')
      .set('Authorization', `Bearer ${tokenA}`);
    assert.equal(ownProfile.status, 200);
    assert.equal(ownProfile.body.data.profile.skills.length, 0);
    assert.notEqual(ownProfile.body.data.profile.id, undefined);
  } finally {
    await prisma.user.deleteMany({ where: { email: { in: [emailA, emailB] } } });
  }
});

test('invalid profile values are rejected with safe validation errors', async () => {
  const email = `sec-validation-${randomUUID()}@example.test`;
  try {
    const reg = await request(app).post('/api/v1/auth/register')
      .send({ email, password, firstName: 'Sec', lastName: 'Validation' });
    const token = reg.body.data.accessToken as string;

    const badSemester = await request(app)
      .patch('/api/v1/profile')
      .set('Authorization', `Bearer ${token}`)
      .send({ semester: 99 });
    assert.equal(badSemester.status, 400);
    assert.equal(badSemester.body.error.code, 'VALIDATION_ERROR');
    assert.ok(Array.isArray(badSemester.body.error.details));
    assert.equal(JSON.stringify(badSemester.body).includes('passwordHash'), false);

    const badProficiency = await request(app)
      .patch('/api/v1/profile')
      .set('Authorization', `Bearer ${token}`)
      .send({ skills: [{ skillId: randomUUID(), proficiency: 9 }] });
    assert.equal(badProficiency.status, 400);
  } finally {
    await prisma.user.deleteMany({ where: { email } });
  }
});

test('unknown routes return a safe 404 without internals', async () => {
  const response = await request(app).get('/api/v1/does-not-exist');
  assert.equal(response.status, 404);
  assert.equal(response.body.error.code, 'NOT_FOUND');
  assert.equal(JSON.stringify(response.body).includes('stack'), false);
});

test('Phase 1 health endpoints remain available', async () => {
  const root = await request(app).get('/');
  assert.equal(root.status, 200);
  assert.equal(root.body.data.status, 'healthy');

  const health = await request(app).get('/api/v1/health');
  assert.equal(health.status, 200);

  const databaseHealth = await request(app).get('/api/v1/health/database');
  assert.equal(databaseHealth.status, 200);
  assert.equal(databaseHealth.body.data.connected, true);

  const ai = await request(app).get('/api/v1/health/ai');
  assert.equal(ai.status, 200);
  assert.equal(ai.body.data.configured, true);
  assert.equal(ai.body.data.provider, 'openrouter');
  assert.equal(Object.hasOwn(ai.body.data, 'apiKey'), false);

  const integrations = await request(app).get('/api/v1/health/integrations');
  assert.ok(integrations.status === 200 || integrations.status === 503);
  assert.equal(integrations.body.data.status, integrations.body.success ? 'healthy' : 'partial');
  assert.equal(typeof integrations.body.data.ai.provider, 'string');
});
