# ORBIT architecture

Status: **proposed** (Phase 0). Nothing has been moved yet. See
[`migration-map.md`](architecture/migration-map.md) for the file-by-file plan and
[`adr/0001-layered-feature-slices.md`](adr/0001-layered-feature-slices.md) for the
decision record.

## Goals

- Make ownership obvious: a file belongs to exactly one layer and, inside
  `features/` and `engine/`, to exactly one slice.
- Make the dependency direction enforceable by tooling, not by review memory.
- Keep behavior identical: no logic edits, no export renames, no route changes.
- Keep the existing visual identity and UI untouched.

## Layers

| Layer | Owns | May import |
| --- | --- | --- |
| `app/` | Expo Router routes only: thin wrappers that render a feature screen. Route paths are URLs and never change. | features, shared |
| `features/` | Vertical product slices (`chat`, `tasks`, `workflows`, `calendar`, `buddy`, `plugins`, `channels`, `artifacts`, `settings`, `onboarding`, `agents`, `make`, `navigation`). Each slice has `ui/`, `hooks/`, `state/`, an `index.ts` public API and colocated tests. | engine, platform, shared; **other features only through their `index.ts`** |
| `engine/` | The agent core and domain logic, **zero React/UI**: `agent-runtime`, `agent-actions`, `hybrid-agent`, `harness`, `hermes`, `subagents`, `skills`, `permissions`, `safety`, `memory`, `mcp`, `sandbox`, `ai`, `monitoring`, `plugins`. | platform (infrastructure only), shared |
| `platform/` | Infrastructure adapters: database, storage/session, auth, notifications, haptics, voice, local files, connections, telemetry, diagnostics, layout storage. | shared |
| `shared/` | Reusable, domain-free building blocks: `ui/`, `hooks/`, `theme/`, `utils/`, `types/`, `shell/`, `constants/`. | nothing else in `src/` |
| `testing/` | Test infrastructure only (Node SQLite adapter, artifact DB fixtures, Vitest setup). | shared, platform |

## Dependency diagram

```mermaid
flowchart TB
  app["app/ (routes)"]
  features["features/ (slices)"]
  engine["engine/ (agent core, no React)"]
  platform["platform/ (infra adapters)"]
  shared["shared/ (UI kit, utils, theme)"]
  testing["testing/"]

  app --> features
  app --> shared
  features --> engine
  features --> platform
  features --> shared
  engine --> platform
  engine --> shared
  platform --> shared
  testing --> shared
  testing --> platform
```

## Rules

1. Imports point down only. Nothing imports upward.
2. A feature imports another feature only through `features/<name>/index.ts`.
3. `engine/` never imports `react`, `react-native`, `features/` or `app/`.
4. `shared/` imports nothing from other `src/` layers.
5. No circular dependencies. Cycles are fixed with dependency inversion
   (an interface/port owned by the lower layer), never by hiding the edge.
6. A slice exposes exactly what other layers need through its `index.ts`.
   Everything else stays private.
7. Alias imports only (`@/...`); no `../../../` chains.
8. One component per file; no `utils.ts` dumping grounds; tests are colocated
   (`*.test.ts` for Vitest, `*.rn.test.tsx` for Jest).

### Interpretation to confirm

The brief's rule 1 places `engine` and `platform` as siblings under
`features`, both pointing at `shared`. That literal reading forbids
`engine -> platform`, but the engine must persist through the database adapter
that lives in `platform`. This document assumes **`engine` may use `platform`
for infrastructure, and `platform` never imports `engine`**. The alternative is
to move the database and secure storage below both (for example into `shared`
or a `core/infra` layer). This is listed as a decision in the final report.

## Feature slice anatomy

```text
features/chat/
  ui/            screens and components (AgentChatView, Composer, ChatBubble, ...)
  hooks/         useChatTurn, useChatDraft
  state/         chat store, preferences, attachments, follow-ups
  index.ts       public API used by app/ and other features
  *.test.ts      colocated tests
```

## Enforcement (Phase 1, after approval)

- ESLint boundary rules for the five dependency rules.
- `.dependency-cruiser.cjs` as the graph-level check, warn-only with the
  current violations baselined (see the migration map).
- `npm run arch:check` wired into `.github/workflows/ci.yml`.

## Current state

The repository is already domain-oriented (`src/lib` has 23 feature folders),
which is why this is a re-layering rather than a rewrite. The main defects are
ambiguous ownership (`lib/hooks.ts` vs `hooks/`), a file shadowing a directory
(`lib/subagents.ts`), duplicated test infrastructure and no enforced boundary.
The two `subagents` entries and the duplicate test adapter were already
resolved in the current working tree; the map records the final state.
