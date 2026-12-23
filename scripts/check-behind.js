// AOS26: tells a new Claude Code session when this copy of the code is older
// than GitHub's main (the SessionStart hook in .claude/settings.json runs it).
// `git status` says "clean" even when main has moved on, so work could start
// on old code. It only fetches and reports: it never pulls or changes a file.
import { execFileSync } from 'node:child_process';

function git(...args) {
  return execFileSync('git', args, {
    encoding: 'utf8',
    timeout: 15_000,
    stdio: ['ignore', 'pipe', 'ignore'],
    env: { ...process.env, GIT_TERMINAL_PROMPT: '0' }, // never wait for a password
  }).trim();
}

try {
  git('fetch', '--quiet', 'origin', 'main');
  const behind = Number(git('rev-list', '--count', 'HEAD..origin/main'));
  if (behind > 0) {
    const branch = git('branch', '--show-current') || 'this checkout';
    console.log(
      `${branch} is ${behind} commit${behind === 1 ? '' : 's'} behind origin/main. ` +
        'Tell Aathi, and read or branch from origin/main before reviewing or changing code.',
    );
  }
} catch {
  // Offline or no access: say so, but never stop the session from opening.
  console.log('Could not check GitHub: this copy of the code may be older than origin/main.');
}
