// AOS26: what the Student app asks about itself (student app #15). Without the
// Play Store phones don't update by themselves, so the app shows a message on
// Home when `newest` is newer than itself.

import { config } from '../config/env.js';

export function getNewestVersion(req, res) {
  const { newestVersion: version, downloadUrl } = config.studentApp;
  res.json({ newest: version && downloadUrl ? { version, downloadUrl } : null });
}
