// AOS26: GET /api/health (no login). Render calls it to check the server is alive.

import { Router } from 'express';
import { getHealth } from '../controllers/health.controller.js';

export const healthRouter = Router();

healthRouter.get('/', getHealth);
