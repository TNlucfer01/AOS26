// AOS26: starts the API server.

import { createApp } from './app.js';
import { config } from './config/env.js';
import { pool } from './config/db.js';
import { startReminderTimer } from './services/reminder.service.js';
import { startCompetitionTimer } from './services/competition.lifecycle.js';
import { startAssessmentTimer } from './services/assessment.clock.js';
import { channelsAtStart } from './services/transport.js';

const app = createApp();

const server = app.listen(config.port, () => {
  console.log(`AOS26 API listening on http://localhost:${config.port}`);
  for (const line of channelsAtStart()) console.log(line);
  if (!pool) console.warn('Warning: DATABASE_URL is not set, so database routes will fail.');
  else {
    // Automatic reminders (M07), competition clock (M10) and assessment clock (app #19).
    startReminderTimer();
    startCompetitionTimer();
    startAssessmentTimer();
  }
});

// When Render stops or redeploys the server it sends SIGTERM. Finish open
// requests and close database connections cleanly instead of cutting them off.
process.on('SIGTERM', () => {
  server.close(async () => {
    await pool?.end();
    process.exit(0);
  });
});
