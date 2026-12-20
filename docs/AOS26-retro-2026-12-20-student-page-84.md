AOS26

# Retro: Academy app #84 (Student page redesign, 2026-12-20)

Session: implemented `TNlucfer01/AOS26-academy-app#84` (`Student page redesign`, A-09, AD-24) in PR #102 (`AOS26-84-student-page-redesign`).

## Findings (ordered by severity)

1. **Navigation — Sibling-repo pointer (`AOS26` ↔ `AOS26-academy-app`)**
   - `/implement #84` was invoked from `AOS26`, which only holds the Node/Express API and React website. Because `CLAUDE.md` did not record the local path to `AOS26-academy-app`, we had to stop and ask for the Flutter folder.
   - **Action**: Added the `C:\Users\WIN10\Aathi\mt\AOS26-academy-app\aos_academy_app` pointer to `AOS26/CLAUDE.md` and the `C:\Users\WIN10\Aathi\mt\Abacus-online\AOS26` pointer to `AOS26-academy-app/CLAUDE.md`.

2. **Automated checks — `FamilyMessage.status` literals and AD-19 theme tokens**
   - `.github/workflows/AOS26-app-checks.yml` checks for raw `AssessmentStatus` literals (`draft|sent|closed`) in `lib/ui`, but not `FamilyMessage` status literals (`sending|sent|failed`) or raw `Color(0x` / `fontSize:` (AD-19).
   - **Candidate**: Add both deterministic grep checks to `Architecture guardrails` in `AOS26-app-checks.yml` and `tool/check.ps1`.

3. **Information access — Shared `errorMessageOf(Exception)` helper**
   - `lib/ui/core/command_api_error.dart` only exposes `errorMessage` on `Command<Object?>`, not on `Exception` / `Failure<T>` for ViewModels that `Future.wait` multiple repository calls.
   - **Candidate**: Extract `String errorMessageOf(Object? error)` in `command_api_error.dart` and reuse it in `CommandApiError.errorMessage`.

4. **Tool economy — Avoid duplicate full `flutter test` runs**
   - Full `flutter test` takes ~6m30s on Windows and also runs in the `git push` pre-push hook.
   - **Action**: Use `.\tool\check.ps1 -SkipTests` and targeted `flutter test <dir>` during iteration, leaving the full suite to a single end-of-task run or the pre-push hook.
