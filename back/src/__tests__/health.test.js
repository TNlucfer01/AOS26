// AOS26: first tests. Run with `npm test` (uses Node's built-in test runner).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../app.js';
import { signToken } from '../middlewares/auth.js';
import { sessionLookups } from '../services/session.service.js';
import { ownerStore } from '../models/owner.model.js';

// Pretend database for the owner check, so these tests need no Postgres:
// owner A changed the password long ago; owner B changed it just now.
const OWNER_A = '11111111-1111-4111-8111-111111111111';
const OWNER_B = '22222222-2222-4222-8222-222222222222';
sessionLookups.owner = async (id) =>
  ({ [OWNER_A]: new Date('2026-01-01T00:00:00Z'), [OWNER_B]: new Date() })[id];

ownerStore.findById = async (id) =>
  id === OWNER_A ? { id, name: 'Owner A', email: 'a@example.com', last_login_at: null } : undefined;

const app = createApp();

test('GET /api/health answers ok', async () => {
  const res = await request(app).get('/api/health');
  assert.equal(res.status, 200);
  assert.equal(res.body.status, 'ok');
});

test('unknown route uses the shared error format', async () => {
  const res = await request(app).get('/api/nope');
  assert.equal(res.status, 404);
  assert.equal(res.body.error.code, 'NOT_FOUND');
  assert.ok('field' in res.body.error);
});

test('owner routes need a login', async () => {
  const res = await request(app).get('/api/owner/auth/me');
  assert.equal(res.status, 401);
  assert.equal(res.body.error.code, 'NOT_LOGGED_IN');
});

test('an academy token cannot open owner routes', async () => {
  const token = signToken({ sub: '7', role: 'academy', academyId: '7' });
  const res = await request(app).get('/api/owner/auth/me').set('Authorization', `Bearer ${token}`);
  assert.equal(res.status, 403);
});

test('an academy token without an academyId reaches no academy route (#2)', async () => {
  // The academy session check (app #3) finds the academy by academyId, so
  // such a token is never current.
  const token = signToken({ sub: '7', role: 'academy' });
  const res = await request(app).get('/api/academy/competitions').set('Authorization', `Bearer ${token}`);
  assert.equal(res.status, 401);
  assert.equal(res.body.error.code, 'SESSION_EXPIRED');
});

test('an owner token can open owner routes', async () => {
  const token = signToken({ sub: OWNER_A, role: 'owner' });
  const res = await request(app).get('/api/owner/auth/me').set('Authorization', `Bearer ${token}`);
  assert.equal(res.status, 200);
  assert.equal(res.body.owner.id, OWNER_A);
  assert.equal(res.body.owner.password_hash, undefined, 'never send the hash');
});

test('a token made before the last password change is refused', async () => {
  // iat = when the token was made; here one hour ago, before owner B's change.
  const token = signToken({ sub: OWNER_B, role: 'owner', iat: Math.floor(Date.now() / 1000) - 3600 });
  const res = await request(app).get('/api/owner/auth/me').set('Authorization', `Bearer ${token}`);
  assert.equal(res.status, 401);
  assert.equal(res.body.error.code, 'SESSION_EXPIRED');
});

test('a token for an owner who no longer exists is refused', async () => {
  const token = signToken({ sub: '33333333-3333-4333-8333-333333333333', role: 'owner' });
  const res = await request(app).get('/api/owner/auth/me').set('Authorization', `Bearer ${token}`);
  assert.equal(res.status, 401);
});
