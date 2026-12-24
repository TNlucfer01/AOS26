// AOS26: the WHERE of a list. Every list page (students, payments,
// competitions, ...) builds its filters here, so escaping what someone typed in
// a search box is written once (card 15).
//
//   const f = listFilter();
//   f.search(search, ['s.name', 's.roll_no']); // nothing typed: nothing added
//   f.is('s.level', level);                    // undefined: every Level
//   f.add('s.created_at >= ?', from);          // ? is the value, as often as needed
//   query(`SELECT ... ${f.where()}`, f.params);

/** The text to find anywhere, for ILIKE: "50%" means the text "50%", not "50" and anything. */
function anywhere(text) {
  return `%${text.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
}

const isSet = (value) => value !== undefined && value !== null && value !== '';

export function listFilter() {
  const parts = [];
  const params = [];

  /** Adds a value and gives its place, e.g. "$3", for SQL outside the WHERE. */
  const place = (value) => `$${params.push(value)}`;

  return {
    params,
    place,
    /** Always there. With a value, each ? in the SQL stands for it. */
    add(sql, ...value) {
      if (!value.length) parts.push(sql);
      else {
        const at = place(value[0]);
        parts.push(sql.replaceAll('?', () => at));
      }
    },
    /** column = value, when a value was picked. */
    is(column, value) {
      if (isSet(value)) this.add(`${column} = ?`, value);
    },
    /** The text anywhere in one of the columns, when something was typed. `or`: SQL that also counts. */
    search(text, columns, or) {
      if (!isSet(text)) return;
      const tests = columns.map((c) => `${c} ILIKE ?`);
      if (or) tests.push(or);
      this.add(`(${tests.join(' OR ')})`, anywhere(text));
    },
    where: () => (parts.length ? `WHERE ${parts.join(' AND ')}` : ''),
  };
}
