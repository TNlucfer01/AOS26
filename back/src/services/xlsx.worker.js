// AOS26: reads one Excel file on its own thread, started by xlsx.reader.js.
//
// Why a thread: a small file can say it has a million empty rows, and reading
// that needs more memory than the free Render server has. Here it can only
// stop this thread, never the API, so a bad file can't end a running exam.

import { parentPort, workerData } from 'node:worker_threads';
import { readSheet } from 'read-excel-file/node';

/** A cell as text, the way it looks in Excel. Whole numbers keep every digit. */
function cellText(value) {
  if (value === null || value === undefined) return '';
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  return String(value).trim();
}

const sheet = await readSheet(Buffer.from(workerData.file));
const rows = [];
let tooManyRows = false;
for (const [i, cells] of sheet.entries()) {
  const texts = cells.map(cellText);
  if (texts.every((t) => t === '')) continue;
  if (rows.length === workerData.maxRows) {
    tooManyRows = true;
    break;
  }
  rows.push({ row: i + 1, cells: texts });
}
parentPort.postMessage({ rows, tooManyRows });
