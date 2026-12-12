AOS26

# Domain Docs

How the engineering skills should consume this repo's domain documentation when exploring the codebase.

## Before exploring, read these

- **`AOS26-GLOSSARY.md`** at the repo root: the agreed meaning of each domain word.
- **`design/AOS26-00-overview.md`**: the design-phase decisions (D-1 to D-58), assumptions (A-n) and open questions (OQ-n). Treat each D-n like an ADR.
- **`docs/adr/`**: read ADRs that touch the area you're about to work in. These hold decisions made after the design phase.
- For detail on a feature, the step files in `design/` (`AOS26-01-problem.md` to `AOS26-10-test-plan.md`) and the generated `design/modules/` files.

If any of these files don't exist, **proceed silently**. Don't flag their absence; don't suggest creating them upfront. The `/domain-modeling` skill (reached via `/grill-with-docs` and `/improve-codebase-architecture`) creates them lazily when terms or decisions actually get resolved.

## Company naming rule (AOS26)

Every doc written here follows the AOS26 rule from `CLAUDE.md`:

- The glossary is `AOS26-GLOSSARY.md`, not `GLOSSARY.md`.
- ADRs are named `docs/adr/AOS26-0001-<slug>.md`, `AOS26-0002-<slug>.md`, and so on.
- Line 1 of every doc is `AOS26`, before the title.

## File structure

Single-context repo:

```
/
├── AOS26-GLOSSARY.md
├── design/
│   └── AOS26-00-overview.md     ← D-n decisions from the design phase
├── docs/adr/
│   ├── AOS26-0001-<slug>.md      ← decisions made while building
│   └── AOS26-0002-<slug>.md
├── back/
└── front/
```

## Use the glossary's vocabulary

When your output names a domain concept (in an issue title, a refactor proposal, a hypothesis, a test name), use the term as defined in `AOS26-GLOSSARY.md`. Don't drift to synonyms the glossary explicitly avoids.

Until a term is in the glossary, take it from the design docs (academy, student, assessment, competition, level, package, and so on).

If the concept you need isn't in the glossary or the design docs, that's a signal: either you're inventing language the project doesn't use (reconsider) or there's a real gap (note it for `/domain-modeling`).

## Flag decision conflicts

If your output contradicts an existing ADR or a D-n decision, surface it explicitly rather than silently overriding:

> _Contradicts D-26 (no grace period), but worth reopening because…_
