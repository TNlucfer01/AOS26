// AOS26: the id of each row in a Table. Rows with no id, or the same one, are
// drawn on top of each other, so the Table asks here first.
import { wrongInput } from './wrongInput.js';

export function rowIds(rows, rowKey) {
  const seen = new Set();
  return rows.map((row, index) => {
    const id = row[rowKey];
    if (id !== undefined && id !== null && !seen.has(id)) {
      seen.add(id);
      return id;
    }
    wrongInput(
      id === undefined || id === null
        ? `Table: row ${index + 1} has no "${rowKey}". Pass rowKey with the name of the field that is different on every row.`
        : `Table: two rows have the same "${rowKey}" (${id}).`,
    );
    return `row-${index}`; // still drawn, on its own line
  });
}
