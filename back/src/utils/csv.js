// AOS26: turns rows into a CSV file (Export CSV buttons).
// columns = [[header, (row) => value], ...]
// Why the quoting: a comma or quote inside a name would otherwise break
// the columns. A leading = + - @ is made safe so Excel doesn't run it as a
// formula (a known trick called "CSV injection").

function cell(value) {
  if (value === null || value === undefined) return '';
  let text = String(value);
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\n\r]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

export function toCsv(columns, rows) {
  const lines = [columns.map(([header]) => cell(header)).join(',')];
  for (const row of rows) lines.push(columns.map(([, get]) => cell(get(row))).join(','));
  return `${lines.join('\r\n')}\r\n`;
}

/** Sends a CSV download. The BOM makes Excel read ₹ and Tamil names right. */
export function sendCsv(res, filename, columns, rows) {
  res.set('Content-Type', 'text/csv; charset=utf-8');
  res.set('Content-Disposition', `attachment; filename="${filename}"`);
  res.send(`\uFEFF${toCsv(columns, rows)}`); // the BOM tells Excel it is UTF-8 (₹, Tamil names)
}
