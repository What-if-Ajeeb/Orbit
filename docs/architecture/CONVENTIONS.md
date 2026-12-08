# Conventions

These apply to every file under `src/`. They are enforced by ESLint,
dependency-cruiser or review; see `docs/ARCHITECTURE.md`.

## Layers and imports

- Import across layers only downward: `app -> features -> (engine, platform) -> shared`.
- Import another feature only through `features/<name>/index.ts`.
- Alias imports only: `@/...`. No `../../../` chains (a single `./sibling` or
  `../parent` is fine inside one slice).
- `engine/` is UI-free: no `react` or `react-native` imports.

## Files and naming

- One component per file; the file name is the component name in PascalCase
  (`ChatBubble.tsx`).
- Non-component modules are camelCase (`chat-store.ts`); classes are PascalCase
  inside them.
- One responsibility per file. No `utils.ts` or `helpers.ts` dumping grounds:
  name the behavior (`utf8.ts`, `dates.ts`) or put it beside its only consumer.
- Platform-specific files use Expo/Metro suffixes: `native.android.ts`,
  `native.ts`.
- No file may share a base name with a sibling directory (`subagents.ts` next to
  `subagents/`), because module resolution then depends on which form the
  importer wrote.

## Tests

- Colocated with the subject, same folder.
- `*.test.ts` / `*.test.tsx` run under Vitest (node).
- `*.rn.test.tsx` / `*.rn.test.ts` run under Jest (React Native renderer).
- Tests use the merged helpers in `src/testing/`; new tests should build the real
  schema with `openTestDatabase()` + `migrateDbIfNeeded()` instead of copying a
  schema snapshot.

## State and side effects

- Every effect that subscribes, starts a timer or starts work that can resolve
  later must clean up or cancel.
- A promise started from a React event handler or effect is awaited or has an
  explicit `.catch`.
- Report success only after the underlying write is verified.

## Exports

- A slice's `index.ts` is its public API. Keep it intentional; everything else
  is private by default.
