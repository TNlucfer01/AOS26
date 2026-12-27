// AOS26: what an Excel file holds, as the rows of one table (D-90). The server
// reads the file and gives every reason; this only puts its three lists together.

/** The biggest file the server reads. */
export const MAX_FILE_BYTES = 1024 * 1024;

/**
 * @param {{ ready?: object[], toFix: object[], skipped: object[] }} answer a check or an import
 * @returns {{ row: number, name: string, result: 'ready' | 'fix' | 'there', details: string[] }[]}
 *   in the order of the file
 */
export function importRows({ ready = [], toFix, skipped }) {
  return [
    ...toFix.map((r) => ({ row: r.row, name: r.name, result: 'fix', details: r.reasons })),
    ...skipped.map((r) => ({ row: r.row, name: r.name, result: 'there', details: [r.reason] })),
    ...ready.map((r) => ({ row: r.row, name: r.name, result: 'ready', details: [r.levelName] })),
  ].sort((a, b) => a.row - b.row);
}
