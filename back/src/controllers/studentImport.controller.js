// AOS26: the Excel template for the Student import (#217). Public, so a phone
// can open it in its browser without a login: it holds no one's data. The file
// is made by hand in Excel's own format; a test checks its headings.

import { fileURLToPath } from 'node:url';

const TEMPLATE = fileURLToPath(new URL('../assets/AOS26-student-import-template.xlsx', import.meta.url));

export function sendImportTemplate(req, res) {
  res.download(TEMPLATE, 'Abacus Online students.xlsx');
}
