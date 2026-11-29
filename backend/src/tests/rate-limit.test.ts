import './setup.js';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import request from 'supertest';
import { app } from '../app.js';

// This file runs in its own process (node --test isolates files), so the
// in-memory rate limiter starts from a clean state and the limit is deterministic.
test('authentication rate limiting returns 429 after the configured threshold', async () => {
  const email = `ratelimit-${randomUUID()}@example.test`;
  let limited = false;
  let sawNonLimited = false;

  for (let attempt = 0; attempt < 15; attempt += 1) {
    const response = await request(app)
      .post('/api/v1/auth/register')
      .send({ email, password: 'short', firstName: 'Rate', lastName: 'Limit' });

    if (response.status === 429) {
      limited = true;
      assert.equal(response.body.error.code, 'RATE_LIMITED');
      assert.equal(response.body.success, false);
    } else {
      sawNonLimited = true;
      assert.ok(response.status === 400, `Unexpected status ${response.status}`);
    }
  }

  assert.ok(sawNonLimited, 'Early attempts should be processed before the limit is reached.');
  assert.ok(limited, 'Rate limiter must eventually return 429.');
});
