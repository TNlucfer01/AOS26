// AOS26: tests for the Abacus Competition Levels Guide question generator
// and Level 8 decimal validation on /api/owner/questions.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../app.js';
import { signToken } from '../middlewares/auth.js';
import { sessionLookups } from '../services/session.service.js';
import { questionStore } from '../models/question.model.js';
import { computeAnswer } from '../controllers/question.controller.js';
import { generateAllLevels } from '../utils/questionGenerator.js';

const OWNER = '88888888-8888-4888-8888-888888888888';
sessionLookups.owner = async (id) => (id === OWNER ? new Date('2026-01-01T00:00:00Z') : undefined);
const token = signToken({ sub: OWNER, role: 'owner' });
const asOwner = (req) => req.set('Authorization', `Bearer ${token}`);
const app = createApp();

test('generated 9,000 questions match every constraint in Abacus_Competition_Levels_Guide.pdf', () => {
  const all = generateAllLevels(1000);
  assert.equal(all.length, 9000);

  const byLevel = new Map();
  const seen = new Set();

  for (const q of all) {
    const key = `${q.level}:${q.type}:${q.numbers.join(',')}`;
    assert.equal(seen.has(key), false, `Duplicate question: ${key}`);
    seen.add(key);

    // Every answer matches computeAnswer and is non-negative.
    assert.ok(q.answer >= 0, `Negative answer in ${q.blockId}: ${q.answer}`);
    assert.ok(Math.abs(q.answer - computeAnswer(q.type, q.numbers)) < 1e-6, `Mismatch in ${q.blockId}`);

    if (q.type === 'add_sub') {
      let running = 0;
      for (const n of q.numbers) {
        running = Math.round((running + n) * 100) / 100;
        assert.ok(running >= 0, `Negative running total in ${q.blockId}: ${q.numbers}`);
        if (q.level === 0) {
          assert.ok(Number.isInteger(n) && Math.abs(n) >= 1 && Math.abs(n) <= 9);
          assert.ok(running >= 0 && running <= 9, `Z-level overflow in ${q.blockId}: ${q.numbers}`);
        }
      }
    }

    if (q.blockId === 'L6_4R_2D3D_ADD') {
      assert.ok(
        q.numbers.every((n) => n > 0),
        'Level 6 2D/3D block must be addition-only',
      );
      assert.ok(q.numbers.some((n) => n >= 10 && n <= 99));
      assert.ok(q.numbers.some((n) => n >= 100 && n <= 999));
      assert.ok(q.answer >= 530 && q.answer <= 1590);
    }

    if (q.blockId === 'L8_6R_DEC') {
      assert.equal(q.numbers.length, 6);
      assert.ok(
        q.numbers.some((n) => !Number.isInteger(n)),
        'Decimal block must have decimal operands',
      );
      assert.ok(q.answer >= 7.27 && q.answer <= 25.95);
    }

    if (q.type === 'divide') {
      const [dividend, divisor] = q.numbers;
      assert.equal(dividend % divisor, 0, `Remainder in ${q.blockId}: ${dividend} / ${divisor}`);
    }

    const list = byLevel.get(q.level) ?? [];
    list.push(q);
    byLevel.set(q.level, list);
  }

  const expectedCounts = {
    0: { add_sub: 1000, multiply: 0, divide: 0 },
    1: { add_sub: 1000, multiply: 0, divide: 0 },
    2: { add_sub: 1000, multiply: 0, divide: 0 },
    3: { add_sub: 1000, multiply: 0, divide: 0 },
    4: { add_sub: 600, multiply: 400, divide: 0 },
    5: { add_sub: 600, multiply: 200, divide: 200 },
    6: { add_sub: 500, multiply: 300, divide: 200 },
    7: { add_sub: 400, multiply: 300, divide: 300 },
    8: { add_sub: 600, multiply: 200, divide: 200 },
  };

  for (let level = 0; level <= 8; level++) {
    const qs = byLevel.get(level) ?? [];
    assert.equal(qs.length, 1000, `Level ${level} count`);
    const counts = { add_sub: 0, multiply: 0, divide: 0 };
    for (const q of qs) counts[q.type]++;
    assert.deepEqual(counts, expectedCounts[level], `Level ${level} type split`);
  }
});

test('Level 8 add_sub accepts decimals (up to 2 places), other levels require whole numbers', async () => {
  const origCreate = questionStore.create;
  const origFindSame = questionStore.findSame;
  questionStore.findSame = async () => null;
  questionStore.create = async (q) => ({ id: 1, ...q, created_at: new Date().toISOString() });
  try {
    const ok = await asOwner(
      request(app)
        .post('/api/owner/questions')
        .send({ level: 8, type: 'add_sub', numbers: [4.5, 3.25, -1.2], answer: 6.55 }),
    );
    assert.equal(ok.status, 201);
    assert.deepEqual(ok.body.question.numbers, [4.5, 3.25, -1.2]);
    assert.equal(ok.body.question.answer, 6.55);

    const badLevel = await asOwner(
      request(app)
        .post('/api/owner/questions')
        .send({ level: 1, type: 'add_sub', numbers: [4.5, 3.2], answer: 7.7 }),
    );
    assert.equal(badLevel.status, 400);
    assert.equal(badLevel.body.error.field, 'numbers');

    const badTooManyDecimals = await asOwner(
      request(app)
        .post('/api/owner/questions')
        .send({ level: 8, type: 'add_sub', numbers: [4.512, 3.2], answer: 7.712 }),
    );
    assert.equal(badTooManyDecimals.status, 400);
    assert.equal(badTooManyDecimals.body.error.field, 'numbers');
  } finally {
    questionStore.create = origCreate;
    questionStore.findSame = origFindSame;
  }
});
