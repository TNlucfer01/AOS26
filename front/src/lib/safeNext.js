// AOS26: where to go after the login (?next=…): only to a page of this website,
// never to another site. The browser itself says what an address means, because
// "//evil.com" and "/\\evil.com" are both another site.
export function safeNext(next, here) {
  if (!next?.startsWith('/')) return '/';
  const url = URL.canParse(next, here) ? new URL(next, here) : null;
  return url?.origin === here ? next : '/';
}
