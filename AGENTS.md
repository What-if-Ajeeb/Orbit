This is an Expo/React Native mobile application. Prioritize mobile-first patterns, performance, and cross-platform compatibility.

## Expo has changed — do not trust your training data

Expo ships breaking changes every SDK release. APIs you remember are likely renamed, moved, or removed. Before writing any code that touches an Expo, EAS, or React Native API:

1. Read the major version of the `expo` package in `package.json`.
2. Fetch the matching versioned docs: `https://docs.expo.dev/versions/v<major>.0.0/`
3. For anything else, fetch https://docs.expo.dev/llms.txt — an index of all Expo docs with corrections to common LLM misconceptions. Follow its links to the specific page you need; never answer from memory.

## Commands

Use `bunx` instead of `npx` if the project uses bun (`bun.lock` present).

```bash
npx expo install <package>  # ALWAYS use instead of npm/yarn/pnpm/bun add — resolves SDK-compatible versions
npx expo start              # start the dev server
npx expo lint               # lint
npx tsc --noEmit            # typecheck
npx expo-doctor             # diagnose dependency and config issues
npx expo install --fix      # fix incompatible package versions
```

Run lint and typecheck before declaring any task done.

## Git workflow

`main` is protected. Never commit or push to it directly.

1. Run `bash scripts/git/setup.sh` once per clone (installs hooks + Git defaults).
2. Create a topic branch: `git switch -c feat/<topic>` (or `fix/`, `chore/`, `ci/`, `docs/`).
3. Commit with Conventional Commits: `feat(chat): add retry`, `fix(settings): ...`.
4. Push the branch and open a PR against `main`. Required checks: `Validate`, `Build Android`, `PR title`.
5. Squash-merge only after CI is green.

Full policy: `docs/GIT_WORKFLOW.md`. Hooks and branch protection block direct `main` pushes; do not bypass them routinely.

## Navigation & Routing

- Use **Expo Router** for all navigation. Routes live in `src/app/` — every file there is a screen, `_layout.tsx` files define navigators. Keep non-route code (components, hooks, utils) outside `src/app/`.
- Import `Link`, `router`, and `useLocalSearchParams` from `expo-router`.
- Docs: https://docs.expo.dev/router/introduction.md

## Architecture rules

The code is organized in one-way layers: `app -> features -> (engine, platform) -> shared`.
Full contract: `docs/ARCHITECTURE.md` · conventions: `docs/architecture/CONVENTIONS.md` ·
decision record: `docs/adr/0001-layered-feature-slices.md`.

- Put product screens in `src/features/<slice>/ui/` and keep `src/app/` routes thin.
- Import another feature only through its `index.ts`.
- `engine/` is UI-free: never import `react` or `react-native` there.
- `shared/` imports nothing else from `src/`.
- Keep chat files small: ESLint warns at 400 lines in `src/features/chat/ui`.
- The hard limit is 600 lines, enforced by `npm run size:check`.
- Five legacy files are baselined in `scripts/file-size-baseline.json`; they may not grow.
- Run `npm run arch:check` before pushing; it fails on new boundary violations.

## Building with EAS

Use EAS to build, sign, and submit the app in the cloud (`eas build`, `eas submit`) and to ship over-the-air updates (`eas update`) — no local Xcode or Android Studio required. Run EAS CLI as `bunx eas-cli <command>` in Bun projects, or `npx eas-cli@latest <command>` otherwise; substitute that for bare `eas` in docs examples.
Docs: https://docs.expo.dev/eas/index.md

## Rules

- If `ios/` and `android/` directories do not exist, they are generated (Continuous Native Generation). Never create or edit them by hand — configure native behavior in `app.json` and config plugins.
- Expo Go only includes its bundled native modules. After adding a library with native code, the app needs a development build: `npx expo run:ios|android` locally, or `eas build --profile development`.
- Prefer recommended Expo modules over third-party libraries, and check your available skills before adding dependencies. Docs: https://docs.expo.dev/versions/latest/index.md

## Adding a tool

**Footprint Ladder — take the highest rung that solves it:**

1. Extend existing code or an existing tool.
2. A declarative **skill** (instructions + steps over tools you already have).
3. A **service-gated** tool: an availability check that answers "is this reachable / opted in?", never per-session surface.
4. A **plugin** tool (`sdk.tools.register()`), which ships without touching core.
5. An **MCP** server tool, synced into the registry.
6. A **new built-in tool** — only when the capability is fundamental, broadly useful, and unreachable any other way.

Most requests belong on rung 2 or 4. Adding a built-in tool is the last rung, not the first.

**Skill or tool?** A skill when the capability is instructions plus commands over tools that already exist. A tool when it needs an API key, custom binary processing, streaming, or a native module.

**Checklist** (all steps required — `src/engine/ai/tool-wiring.test.ts` fails until the decisions are explicit):

1. Define the `AgentTool` in `src/engine/<area>/<name>-tools.ts` — `{ definition: { name, description, parameters }, execute }`. Optional `timeoutMs` and `meta.source`.
2. Register it: add it to the array in `src/engine/ai/tools.ts` (or export a side-effect module imported there).
3. Decide who may call it: add the name to `DEFAULT_ALLOWED_TOOLS` in `src/engine/agent-runtime/agent-settings.ts`, or to `INTENTIONALLY_NOT_DEFAULT` in `src/engine/ai/tool-wiring.test.ts`.
4. Decide how risky it is: a rule in `defaultRules()` in `src/engine/ai/policy.ts` (default is `allow`) and, if needed, a category in `src/engine/permissions/classifier.ts` / `catalog.ts`.
5. Group it: a rule in `TOOLSET_RULES` in `src/engine/hermes/toolsets.ts`.
6. Test it against a real database, not a mocked executor.

You do **not** edit the agent loop, the dispatcher or `secureExecuteTool()` — they are tool-agnostic.

## Multi-File Edits, Bugs & Refactors

Before making changes across multiple files, fixing bugs, or running refactors/migrations, read **docs/OPERATIONS.md**. It defines the verification loop:

1. **Edit** — Make targeted changes across one or more files.
2. **Typecheck** — Run `npx tsc --noEmit`.
3. **Lint** — Run `npx expo lint`.
4. **Export** — Run `npx expo export --platform android --no-bytecode`.
5. **Commit** — Commit only when all checks pass, using Conventional Commits.
6. **Open a PR** — Push a topic branch and open a pull request against `main`. `main` is protected; never push to it directly. Merge only after required checks pass.

If any step fails, fix the error and restart from step 2. Do not skip checks.
