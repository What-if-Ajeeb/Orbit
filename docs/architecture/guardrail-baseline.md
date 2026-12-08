# Guardrail baseline

Recorded when the Phase 1 guardrails were introduced. The tree has not been
migrated yet, so most target-layout rules match nothing; the legacy-interim
rules measure today's tree.

## dependency-cruiser (`npm run arch:check`)

Command:

```bash
npm run arch:check
# depcruise src --config .dependency-cruiser.cjs --ignore-known --output-type err
```

Baseline file: `.dependency-cruiser-known-violations.json` (56 violations).

| Rule | Count | Meaning |
| --- | ---: | --- |
| `no-circular` | 13 edges | 7 strongly connected clusters; 0 static cycles, 1 lazy runtime pair |
| `LEGACY-engine-no-react` | 28 | runtime `react`/`react-native` imports from `src/lib` (type-only imports excluded) |
| `LEGACY-shared-no-outside` | 15 | `src/hooks` importing domain modules |
| `LEGACY-engine-no-up` | 0 | no `lib -> components/context/app` imports |
| target-layout rules | 0 | directories do not exist yet |

Expected result after the baseline: `no dependency violations found` with
`56 known violations ignored`.

Refresh the baseline only when an intentional, reviewed change adds a known
violation:

```bash
npm run arch:baseline
```

Never regenerate it to silence a regression you do not understand.

## ESLint (`npm run lint`)

`import/no-restricted-paths` encodes the layer zones, the per-feature public
API rule (13 × 12 zones) and three legacy-interim zones. Current warning count:
**0** (no `lib -> components/context/app` imports exist). Once `src/features`
and `src/engine` exist, violations appear here automatically in warn-only mode.

## Phase 0 analysis baseline (for comparison)

From `docs/architecture/migration-map.md`: 22 `engine -> react`, 79
`engine -> features/app`, 63 deep `feature -> feature`, 6 `shared -> other`.
The dependency-cruiser baseline differs because the layers do not exist on
disk yet; the numbers converge as files move.

## Baseline after Phase 2c-A (engine core moved)

The `engine/` layer now exists, so its rules became measurable. The baseline
grew by 10 `engine-has-no-react` entries. They are real `react-native`/`react`
runtime imports inside engine modules, kept as known debt because fixing them
is an inversion (logic), not a move:

| Engine file | Import | Proposed follow-up |
| --- | --- | --- |
| `agent-runtime/scheduler.ts` | `react-native` | inject platform capabilities |
| `harness/spine/boot.tsx` | `react` | keep the provider in `features` or `app` |
| `mcp/settings.ts` | `react-native` (Platform) | move Platform check to caller |
| `monitoring/battery.ts` | `react-native` | platform adapter |
| `monitoring/notifications.ts` | `react-native` | platform adapter |
| `monitoring/settings.ts` | `react-native` | platform adapter |
| `permissions/android.ts` | `react-native` | already an Android bridge; belongs in `platform` |
| `permissions/devices.ts` | `react-native` | platform adapter |
| `sandbox/adapters.ts` | `react-native` (Platform) | inject platform |
| `sandbox/mcp-fetch.ts` | `react-native` | inject fetch |

No other new violation appeared; the remaining baseline entries are the
pre-existing cycles and legacy-layout edges.

## Additions after Phase 2d slices

- `engine/artifacts/export.ts` imports `Share` from `react-native` dynamically.
  Pre-existing (it lived in `src/lib` before), listed as engine debt; the fix is to
  move the sharing adapter to `platform/`.

- `engine/calendar/*` and `engine/agent-runtime/workflows.ts` were reclassified from
  features after the boundary check found engine consumers. They add no new
  violation class beyond the entries above.

## After Phase 2d slices (permissions, plugins, tasks, channels)

- `platform-imports-no-up: platform/database/migrations/channel-migration.ts -> engine/channels/types.ts`.
  Known layering tension: the DB migration seeds channels and needs channel name helpers.
  Proposed fix (logic change, separate task): inject the migration from the channels
  module at startup instead of importing it from the database layer.
- `no-circular`: the pre-existing engine cycle cluster (plugins platform/catalog/native
  <-> agent runtime <-> workflow <-> controller <-> tools) re-keyed to new paths. Not new.
- ESLint boundary warnings are warn-only with no baseline mechanism; current count is
  recorded here and should only decrease. They are the engine->react-native imports plus
  legacy paths that still have to move (buddy, chat, hooks).

## After buddy + chat slices (Phase 2d complete)

Final engine/slice migration state: every planned slice has moved. Baseline composition:

| Rule | Count | Nature |
| --- | ---: | --- |
| `engine-has-no-react` | 18 | `react-native`/`react` runtime imports in engine modules (Platform, providers, notification adapters) — needs inversion |
| `no-circular` | 14 edges | the pre-existing engine cycle cluster, re-keyed by path |
| `platform-imports-no-up` | 1 | the documented channel-migration edge |
| `LEGACY-engine-no-react` | 1 | `src/lib/notifications.ts`, deferred (type-only upward imports) |

ESLint boundary warnings (warn-only, no baseline mechanism): 64 warnings, 0 errors.
`orbit-greeting` was reclassified from `features/chat` to `engine/chat` after three engine
consumers were found; the feature index no longer re-exports it.
