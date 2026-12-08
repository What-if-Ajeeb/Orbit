# ADR-0001: Adopt layered feature slices

- Status: proposed
- Date: 2026-12-07
- Deciders: project owner

## Context

ORBIT is a 722-file Expo/React Native application. The current tree is already
domain-oriented (`src/lib` contains 23 domain folders), but:

- UI, domain logic and infrastructure are mixed at the same level
  (`src/lib/plugin-runtime.tsx`, `src/lib/monitoring`, permission dialogs in
  `components/` feeding an engine).
- There is no enforced dependency direction; the graph has 22 direct
  `engine -> react` edges, 79 `engine -> features/app` edges, 63 deep
  feature-to-feature edges and 6 `shared -> other` edges.
- Test infrastructure exists twice (`src/testing` and `src/lib/testing`).
- Names collide (`lib/hooks.ts` vs `hooks/`, `lib/subagents.ts` vs
  `subagents/`), which makes import resolution surprising.

The project wants a structure that stays maintainable for years and that both
humans and coding agents can extend without breaking boundaries.

## Decision

Adopt six layers with one-way dependencies:

`app -> features -> (engine, platform) -> shared`, plus `testing`.

`engine` may use `platform` for infrastructure (this is the one interpretation
the brief leaves open). Feature slices expose a single `index.ts` public API.
Enforce the rules with ESLint boundaries and dependency-cruiser in warn-only
mode with a baseline, then ratchet.

## Alternatives considered

1. **Keep the current layout.** Lowest risk, but boundaries stay unenforced and
   the mixed ownership keeps producing the ambiguity documented above.
2. **Feature-only (no layers).** Slices are clear, but the agent core, UI kit
   and infrastructure would still be mixed inside each slice and could not be
   reused or tested in isolation.
3. **Clean Architecture (entities / use cases / adapters).** Strong isolation,
   but it would force a rewrite of working modules and add ceremony the project
   does not need.
4. **Split into workspace packages** (`@orbit/engine`, `@orbit/ui`, ...).
   Maximum isolation, but Metro/Expo workspace configuration and every import
   would change; it is a much bigger blast radius for the same benefit.

## Consequences

- A mechanical, low-risk migration: files move, imports are rewritten by a
  codemod, behavior does not change.
- Tests move with their subjects; the two test-helper trees merge.
- Every slice gains an explicit public API, which lets future refactors stay
  local.
- Temporary re-export shims are allowed inside a step only and must be removed
  before that step's commit.
- The route tree under `src/app` keeps its filenames and URLs; route files are
  slimmed into wrappers with their screens moving into features.
- Guardrails start warn-only so the 170 existing violations do not block work;
  the baseline shrinks over time.
