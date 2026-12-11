// AOS26: health check. Render calls GET /api/health every few seconds to
// know the server is alive. It returns 200 even when the database is down,
// so a database hiccup doesn't make Render restart the server in a loop;
// the "database" field tells you if Postgres answered.

import { Router } from 'express';
import { pingDatabase } from '../db.js';

export const healthRouter = Router();

healthRouter.get('/', async (req, res) => {
  const database = await pingDatabase();
  res.json({ status: 'ok', service: 'aos26-api', database: database.ok ? 'up' : 'down' });
});
