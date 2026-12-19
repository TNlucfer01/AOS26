// AOS26: builds the Express app. Kept apart from index.js (which starts the
// server) so tests can load the app without opening a network port.

import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import { config } from './config/env.js';
import { errorHandler, notFound } from './middlewares/errorHandler.js';
import { requestLogger } from './middlewares/requestLogger.js';
import { apiRouter } from './routes/index.js';

export function createApp() {
  const app = express();

  // Render puts a proxy in front of us; this makes req.ip and https detection correct.
  app.set('trust proxy', 1);

  // First, so it times the whole request and sees every response, errors too.
  if (config.logRequests) app.use(requestLogger);

  app.use(helmet()); // safe default security headers
  app.use(
    cors({
      origin: config.corsOrigins, // only our website may call the API from a browser
      credentials: true, // allow the login cookie
    }),
  );
  app.use(
    express.json({
      limit: '3mb', // room for a payment proof picture
      // Keep the exact bytes too: the Razorpay webhook signature is checked
      // against the raw body, not the parsed JSON.
      verify: (req, res, buf) => {
        req.rawBody = buf;
      },
    }),
  );
  app.use(cookieParser());

  app.use('/api', apiRouter); // every route is listed in routes/index.js

  app.use(notFound);
  app.use(errorHandler);
  return app;
}
