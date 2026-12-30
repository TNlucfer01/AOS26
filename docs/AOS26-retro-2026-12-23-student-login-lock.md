AOS26

# Retro: student login lock (Student app #5), 23 Dec 2026

## What went well
- The lock rule had two copies. A third login was the moment to make it one module, `services/login.lock.js`.
- The spec review found two gaps the tests had missed, because the tests sent one request at a time.

## What went wrong
- The lock was read before the slow password check and never again, so many guesses sent at once could pass it. A login already in progress could also outlive a new password.
- The pattern was copied from the owner and academy logins without asking whether it was right.

## Added with this retro
- `AOS26-CODING-STANDARDS.md`: check again in the write after a slow step.

## To add
- The same fix for the owner and academy logins: their `recordLogin` doesn't check the lock or the password again.
- A limit on login requests from one address. Nothing in `back/` has one.
