// AOS26: opens an Excel file (.xlsx) that someone uploaded (#217).
//
// The file is untrusted: it is refused when it is too big, unpacks to too
// much, or takes too long, and it is read on its own thread with its own
// memory limit (xlsx.worker.js). Nothing is written to disk or kept.

import { Worker } from 'node:worker_threads';
import { AppError } from '../utils/httpError.js';

export const MAX_FILE_BYTES = 1024 * 1024;
const MAX_UNPACKED_BYTES = 20 * 1024 * 1024;
const MAX_MEMORY_MB = 128;
const MAX_MS = 10_000;

const refuse = (code, message) => new AppError(400, code, message, 'file');
const notExcel = () =>
  refuse('NOT_EXCEL', "This isn't an Excel .xlsx file. Open it in Excel, save it as .xlsx and try again.");
const tooMuch = () =>
  refuse(
    'FILE_TOO_BIG',
    'This file has too much in it. Copy only your student rows into the template and try again.',
  );

/** The file's bytes from the base64 text the apps send. */
export function fileBytes(base64) {
  if (typeof base64 !== 'string' || base64 === '') throw refuse('REQUIRED', 'Choose an Excel file.');
  // 4 letters of base64 hold 3 bytes, so a file too big is refused before it is decoded.
  if (base64.length > Math.ceil(MAX_FILE_BYTES / 3) * 4) {
    throw refuse('FILE_TOO_BIG', 'Choose a file smaller than 1 MB.');
  }
  return Buffer.from(base64, 'base64');
}

/**
 * How big a zip (every .xlsx is one) says its files are once unpacked, or null
 * when it isn't a zip we can read. The list of files is at the end of a zip.
 */
export function unpackedBytes(zip) {
  const end = zip.lastIndexOf(Buffer.from('PK\x05\x06', 'latin1'));
  if (zip.readUInt16BE(0) !== 0x504b || end < 0 || end + 22 > zip.length) return null;
  const files = zip.readUInt16LE(end + 10);
  let at = zip.readUInt32LE(end + 16);
  let total = 0;
  for (let i = 0; i < files; i += 1) {
    if (at + 46 > zip.length || zip.readUInt32LE(at) !== 0x02014b50) return null;
    total += zip.readUInt32LE(at + 24);
    at += 46 + zip.readUInt16LE(at + 28) + zip.readUInt16LE(at + 30) + zip.readUInt16LE(at + 32);
  }
  return total;
}

/**
 * The first sheet's rows that aren't empty, each { row, cells }: the row number
 * Excel shows, and every cell as text. At most `maxRows`; `tooManyRows` says
 * there were more. A file that can't be read is refused (400) with what to do.
 */
export async function readXlsx(file, { maxRows }) {
  const size = file.length < 22 ? null : unpackedBytes(file);
  if (size === null) throw notExcel();
  if (size > MAX_UNPACKED_BYTES) throw tooMuch();

  const worker = new Worker(new URL('./xlsx.worker.js', import.meta.url), {
    workerData: { file, maxRows },
    resourceLimits: { maxOldGenerationSizeMb: MAX_MEMORY_MB },
  });
  let timer;
  try {
    return await new Promise((resolve, reject) => {
      timer = setTimeout(() => reject(tooMuch()), MAX_MS);
      worker.once('message', resolve);
      worker.once('error', (err) => {
        reject(err.code === 'ERR_WORKER_OUT_OF_MEMORY' ? tooMuch() : notExcel());
      });
    });
  } finally {
    clearTimeout(timer);
    await worker.terminate();
  }
}
