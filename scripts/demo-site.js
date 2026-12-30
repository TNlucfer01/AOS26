// AOS26: the whole website and API on one port, with demo data in an in-memory
// database. Nothing is saved, and it can never reach Supabase or send a message.
import { createRequire } from 'node:module';
import path from 'node:path';

const DEMO_ENV = {
  DATABASE_URL: '', // empty + AOS26_DB_TEST = the in-memory database
  AOS26_DB_TEST: '1',
  MAIL_PROVIDER: 'log',
  WHATSAPP_PROVIDER: 'none',
  RAZORPAY_KEY_ID: '',
  RAZORPAY_KEY_SECRET: '',
  FCM_SERVICE_ACCOUNT: '',
  LOG_REQUESTS: 'off',
};

/** Needs front/dist (npm run build). Port 0 = any free port. */
export async function startDemoSite({ email, password, port = 0 }) {
  // Set before the API is imported, because it reads these once, on import.
  Object.assign(process.env, DEMO_ENV);
  const { getClient, query } = await import('../back/src/config/db.js');
  const { createApp } = await import('../back/src/app.js');
  const { hashPassword } = await import('../back/src/services/password.service.js');
  const { LEVELS } = await import('../back/src/services/question.rules.js');
  const { generateLevelQuestions } = await import('../back/src/utils/questionGenerator.js');
  const { seedDemo } = await import('../back/src/utils/seedDemo.js');

  await query(`INSERT INTO owners (name, email, password_hash) VALUES ('Demo owner', $1, $2)`, [
    email,
    await hashPassword(password),
  ]);
  for (const level of LEVELS) {
    const questions = generateLevelQuestions(level, 100);
    await query(
      `INSERT INTO questions (level, type, numbers, answer)
       SELECT $1, q->>'type', ARRAY(SELECT jsonb_array_elements_text(q->'numbers')::numeric), (q->>'answer')::numeric
         FROM jsonb_array_elements($2::jsonb) q`,
      [level, JSON.stringify(questions)],
    );
  }
  const client = await getClient();
  try {
    await seedDemo(client);
  } finally {
    client.release();
  }

  // Express is installed in back/, not here.
  const express = createRequire(path.resolve('back/package.json'))('express');
  const dist = path.resolve('front/dist');
  const api = createApp();
  const site = express();
  site.use((req, res, next) => (req.path.startsWith('/api/') ? api(req, res, next) : next()));
  site.use(express.static(dist));
  site.use((req, res) => res.sendFile(path.join(dist, 'index.html')));
  const server = await new Promise((resolve, reject) => {
    const s = site.listen(port, '127.0.0.1', (err) => (err ? reject(err) : resolve(s)));
  });
  return { url: `http://localhost:${server.address().port}`, query };
}
