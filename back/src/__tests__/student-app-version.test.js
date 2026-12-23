// AOS26: the newest version of the Student app (student app #15).

import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../app.js';
import { config } from '../config/env.js';
import { signToken } from '../middlewares/auth.js';
import { studentLoginStore } from '../models/studentLogin.model.js';
import { sessionLookups } from '../services/session.service.js';

// Pretend database for the login check, so these tests need no Postgres.
sessionLookups.student = async () => new Date('2026-01-01T00:00:00Z');
studentLoginStore.accessFacts = async () => ({ status: 'active', login_paused_at: null, inside: [] });

const app = createApp();
const token = signToken({ sub: '7', role: 'student', academyId: 1, studentId: 7 }, null);
const ask = () => request(app).get('/api/student/app-version').set('Authorization', `Bearer ${token}`);

const before = { ...config.studentApp };
afterEach(() => Object.assign(config.studentApp, before));

test('the newest version and where to download it, as set on the server', async () => {
  Object.assign(config.studentApp, { newestVersion: '1.2.0', downloadUrl: 'https://example.com/app' });
  const res = await ask();
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.deepEqual(res.body, { newest: { version: '1.2.0', downloadUrl: 'https://example.com/app' } });
});

test('nothing to tell while one of the two is not set', async () => {
  for (const set of [
    { newestVersion: '', downloadUrl: '' },
    { newestVersion: '1.2.0', downloadUrl: '' },
    { newestVersion: '', downloadUrl: 'https://example.com/app' },
  ]) {
    Object.assign(config.studentApp, set);
    assert.deepEqual((await ask()).body, { newest: null });
  }
});
