// AOS26: the example answers an app's tests are built on, checked against the real
// server: the same keys and kinds of values, and the same status and code for every
// refusal. Every call the app can make must have one (review of 31 Dec 2026, card 87).

import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';

/** The keys and the kinds of values: { score: 1 } is { score: 'number' }. */
const shape = (value) => {
  if (value === null) return 'null';
  if (Array.isArray(value)) return value.map(shape);
  if (typeof value !== 'object') return typeof value;
  return Object.fromEntries(
    Object.keys(value)
      .sort()
      .map((key) => [key, shape(value[key])]),
  );
};
const like = ({ status, body }) => ({ status, code: body.error?.code, body: shape(body) });
const alike = (a, b) => JSON.stringify(like(a)) === JSON.stringify(like(b));

/** `real` is { name: { status, body } }. With AOS26_WRITE_EXAMPLES=1 the file is written first. */
export async function checkExamples(t, file, real) {
  if (process.env.AOS26_WRITE_EXAMPLES === '1') {
    // An answer that still looks the same keeps its old example, so what changed is easy to see.
    const old = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {};
    const next = Object.entries(real).map(([name, answer]) => [
      name,
      old[name] && alike(old[name], answer) ? old[name] : answer,
    ]);
    writeFileSync(file, `${JSON.stringify(Object.fromEntries(next), null, 2)}\n`);
  }
  const examples = JSON.parse(readFileSync(file, 'utf8'));
  assert.deepEqual(Object.keys(real), Object.keys(examples));
  for (const [name, example] of Object.entries(examples)) {
    await t.test(name, () => assert.deepEqual(like(real[name]), like(example)));
  }
}

/**
 * The routes an app has that no example called.
 * @param {'academy' | 'student'} audience whose routers (academyPlanRouter, ...) to look at
 * @param {{ method: string, url: string }[]} calls the requests behind the examples
 */
export function routesWithoutExample(audience, calls) {
  const folder = new URL('../../routes/', import.meta.url);
  const route = new RegExp(
    `\\b${audience}[A-Z]\\w*Router\\.(get|post|put|patch|delete)\\(\\s*'([^']+)'`,
    'g',
  );
  const routes = readdirSync(folder).flatMap((file) =>
    [...readFileSync(new URL(file, folder), 'utf8').matchAll(route)].map(([, method, path]) => ({
      method: method.toUpperCase(),
      path,
    })),
  );
  assert.ok(routes.length > 0, 'no routes were found, so nothing is checked');
  const called = calls.map(({ method, url }) => `${method} ${new URL(url).pathname}`);
  return routes
    .filter(({ method, path }) => {
      const one = new RegExp(`^${method} /api/${audience}(/auth)?${path.replace(/:\w+/g, '\\d+')}$`);
      return !called.some((c) => one.test(c));
    })
    .map(({ method, path }) => `${method} ${path}`);
}
