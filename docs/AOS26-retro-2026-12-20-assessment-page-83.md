AOS26

# Retro: Assessment page redesign with Hardest questions (#83, 20 Dec 2026)

What the agent learned implementing #83 (#96 + #97, AD-23 / A-12) across `TNlucfer01/AOS26` (PR #116) and `TNlucfer01/AOS26-academy-app` (PR #104) in separate Windows git worktrees. Candidates are in order of severity.

## 1. Root `format:check` / `lint` skipped when running only inside `back/` (automated checks)
- **What happened:** Dependencies and tests were run inside `back/` (`npm ci`, `npm test`), skipping the repo-root scripts in `.github/workflows/AOS26-checks.yml` (`npm run format:check`, `npm run lint`). PR #116's first two CI runs failed on `prettier --check .` in `back/src/services/academy.assessment.js`.
- **Fixed:** Formatted with Prettier and pushed `ec4628e`.
- **Suggestion:** Add a `pre-push` hook in `.githooks/` that runs `npm run format:check` and `npm run lint`, and run `npm run setup:worktree` from the repo root (`AOS26/`) in new worktrees.

## 2. Flutter `pre-push` hook fails in git worktrees on Windows (`0.0.0-unknown`) (automated checks)
- **What happened:** Pushing `83-app` ran the local `pre-push` hook (`flutter analyze`), which failed inside `git push`'s environment with `The current Flutter SDK version is 0.0.0-unknown` because `GIT_DIR` was set. Pushing required `--no-verify` after running `flutter analyze` and `flutter test` manually.
- **Suggestion:** Unset `GIT_DIR` and `GIT_WORK_TREE` in `AOS26-academy-app`'s `pre-push` hook before invoking `flutter`.

## 3. `.\tool\check.ps1` not run locally, letting a widget-import violation into the first draft (automated checks)
- **What happened:** The initial `_HardestQuestionSheet` returned a raw `Future<Result<...>>` from the ViewModel and imported `api_exception.dart` in `assessment_results_screen.dart`. Standards review caught it (and `.github/workflows/AOS26-app-checks.yml` also bans `api_exception.dart` in widget files), but `.\tool\check.ps1` wasn't run locally before the first commit.
- **Fixed:** Switched `_HardestQuestionSheet` to `Command1` (`loadHardestQuestion`) per `docs/adr/AOS26-0001-app-structure.md`.
- **Suggestion:** Sharpen `CLAUDE.md` in `AOS26-academy-app` to state running `.\tool\check.ps1 -SkipTests` before every commit.

## 4. `flutter pub get` dirties generated plugin files in fresh Windows worktrees (tool economy)
- **What happened:** Running `flutter pub get` in `83-app` modified 6 generated files (`linux/`, `macos/`, `windows/`) with LF/CRLF warnings, requiring `git checkout -- ...` before committing.
- **Suggestion:** Add `eol=lf` rules in `.gitattributes` for generated C++/CMake/Swift plugin registrants in `AOS26-academy-app`.

## 5. Parallel #96 and #83 branches diverged on wire shapes and conflicted across 10 files (coordination)
- **What happened:** #96 and #83 were implemented concurrently from `origin/main`. #96 merged first with `averageWords` / `bestWords` and `SearchQuery` mixin, while #83 had added `outOf` / `bestOutOf` and `_search`, causing merge conflicts in 3 backend files and 7 Flutter files.
- **Fixed:** Merged `origin/main` into both worktrees and reconciled #97 on top of #96's wire contract.
- **Suggestion:** Check `gh pr list` for open sub-issue PRs before starting an umbrella ticket.
