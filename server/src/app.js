// AOS26: builds the Express app. Kept apart from index.js (which starts the
// server) so tests can load the app without opening a network port.

import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import { config } from './config.js';
import { errorHandler, notFound } from './lib/errors.js';
import { healthRouter } from './routes/health.js';
import { publicRouter, ownerRouter, academyRouter, studentRouter } from './routes/groups.js';
import { ownerAuthRouter } from './routes/ownerAuth.js';

export function createApp() {
  const app = express();

  // Render puts a proxy in front of us; this makes req.ip and https detection correct.
  app.set('trust proxy', 1);

  app.use(helmet()); // safe default security headers
  app.use(
    cors({
      origin: config.corsOrigins, // only our website may call the API from a browser
      credentials: true, // allow the login cookie
    }),
  );
  app.use(express.json({ limit: '1mb' }));
  app.use(cookieParser());

  app.use('/api/health', healthRouter);
  app.use('/api/public', publicRouter);
  // Login routes first: they must work without a login.
  app.use('/api/owner/auth', ownerAuthRouter);
  app.use('/api/owner', ownerRouter);
  app.use('/api/academy', academyRouter);
  app.use('/api/student', studentRouter);

  app.use(notFound);
  app.use(errorHandler);
  return app;
}
