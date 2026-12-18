# Startup crash notes

Status: **diagnosis only. No code changed.**
Branch: `fix/startup-crash-diagnosis`, from `origin/main` at `fab9701`.

## 1. Startup execution map

### Root layout

| Module | When it runs | Native module | Changed in the last 15 commits |
| --- | --- | --- | --- |
| `platform/observability/early-startup-errors.ts` | first import | React Native `Alert` only | no |
| `@expo-google-fonts/inter/*` | import | none | no |
| `expo-font` | `SplashController` render | Expo Fonts | no |
| `expo-router` (`Stack`, `SplashScreen`) | import + render | Expo Router | no |
| `expo-sqlite` (`SQLiteProvider`) | render | SQLite | no |
| `expo-status-bar` | render | status bar | no |
| `platform/observability/diagnostics.ts` | import + module init | `expo-secure-store` | no package change |
| `platform/observability/ui/FatalErrorBoundary` / `FatalErrorScreen` | render | `expo-clipboard` | no |
| `shared/theme/context.tsx` (`ThemeProvider`) | render + effect | `expo-secure-store` | no |
| `platform/auth/context.tsx` (`SessionProvider`) | render + effect | SQLite + session storage | no |
| `features/onboarding` (`OnboardingProvider`) | render + effect | none native | no |
| `shared/ui/PaperThemeBridge` | render | `react-native-paper` | no |
| `engine/harness/spine/boot.tsx` (`HarnessProvider`) | effect | plugin spine, services on demand | no |
| `lib/notifications` (`configureNotifications`) | effect | `expo-notifications` | no |
| `CalendarReminderRecovery` | effect, dynamic import | `expo-notifications` | no |
| `AgentRuntimeRecovery` | effect, dynamic import | WorkManager / notifications | no |
| `SandboxLifecycle` | unmount only, dynamic import | Rust JNI on demand | no |
| `SplashController` | render + effect | `expo-font` | no |
| `RootNavigator` | render | Expo Router | no |

### App shell after sign-in

`src/app/(app)/_layout.tsx` mounts `TabletLayoutProvider`, `SidebarProvider`, `ChannelsProvider`, `BuddyReactionProvider`, `BottomNavigationProvider`, `ScopeProvider`, `PermissionHost` and `PluginApprovalHost`.

### Chat route

`AgentChatView` → `ChatScreen` → `useChatScreenHooks` touches:

| Native module | Where | Changed in the last 15 commits |
| --- | --- | --- |
| `expo-secure-store` | `useVoiceHint`, theme, session/diagnostics | new hint usage in #217; package unchanged |
| `expo-speech-recognition` | `voice-input.ts`, `voice-stt-session.ts` | code changed in #203/#205/#208/#210; package unchanged |
| `expo-speech` | `MessageActions`, Buddy tab | new voice usage in #204; package unchanged |
| `react-native-svg` | Buddy avatars | UI changed by #209 and earlier |
| `expo-keep-awake` | only the voice route | **added in #204** |

### Voice route

`src/app/(app)/voice.tsx` → `VoiceScreen` imports `expo-keep-awake`, `expo-speech-recognition` and the TTS adapter.

### Rust sandbox

`modules/orbit-mobile-sandbox/android/src/main/java/com/orbit/sandbox/SandboxNative.kt:12` calls `System.loadLibrary("orbit_sandbox_core")`. The CI workflow builds `liborbit_sandbox_core.so` for `armeabi-v7a`, `arm64-v8a`, `x86` and `x86_64` into `modules/orbit-mobile-sandbox/android/src/main/jniLibs/<abi>/`. It is loaded only when the sandbox native class is first used, not by the root layout.

## 2. Release-only risks

- **R8/minify:** disabled. `android/gradle.properties:32` sets `android.enableMinifyInReleaseBuilds=false`; `android/app/build.gradle:69` reads it and `:136` applies `minifyEnabled`. `android/gradle.properties:79` keeps `shrinkResources` false. Missing reflection keep rules are therefore not active in the current release.
- **Proguard file:** `android/app/proguard-rules.pro:10-11` keeps Reanimated classes, but Reanimated is not a dependency. Harmless, but stale.
- **Hermes:** `android/gradle.properties:48` sets `hermesEnabled=true`. Release uses bytecode. `__DEV__` is false, which hides Buddy fallback labels and debug warnings only.
- **Rust library:** a release APK for arm64 must contain `lib/arm64-v8a/liborbit_sandbox_core.so`. If the folder is missing or the ABI does not match, loading the sandbox throws `UnsatisfiedLinkError` at first use.
- **versionCode:** `app.json` has no explicit `android.versionCode`; every CI APK has the same code. For bisecting, uninstall between APKs or use `adb install -r -d`.
- **No OTA:** `expo-updates` is not installed. The crashing build is a full APK.

## 3. What the error boundary covers

`FatalErrorBoundary` is the outermost element returned by `RootLayout` (`src/app/_layout.tsx:112`) and `FatalErrorScreen` is its sibling (`:139`). It wraps the boot watchdog, SQLite provider, theme/session/onboarding providers and the navigator.

It does **not** cover:

- module-evaluation errors before `RootLayout` returns (font imports, native-module imports);
- the module-level calls at `_layout.tsx:38-41` (`preventAutoHideAsync`, `installGlobalDiagnostics`, `markStartupStage`, `markLaunchStarted`);
- event handlers and async callbacks;
- native crashes, JNI `UnsatisfiedLinkError` / `SIGSEGV`, Hermes fatal errors, OOM;
- a failure inside `FatalErrorScreen` itself.

`early-startup-errors.ts` installs a global handler before the heavy imports and shows an Alert for fatal JS errors, but the React crash screen is not mounted at that point. If the process dies, the next launch can show the persisted “Previous launch stopped before Orbit was ready” diagnostic.

## 4. Crash-log mapping (received 2026-12-17)

Two distinct confirmed crash chains are in the log.

### A. Latest fatal: the crash screen itself crashes

`12-17 14:25:11`:

```text
JavascriptException: Error: useAppTheme must be used inside ThemeProvider.
  at AppText
  at FatalErrorScreen
  at FatalErrorBoundary
  at RootLayout
```

Exact chain:

- `src/platform/observability/ui/FatalErrorScreen.tsx:46` (first `AppText`)
- `src/shared/ui/AppText.tsx:31` (`useAppTheme()`)
- `src/shared/theme/context.tsx:133` (throws without `ThemeProvider`)

`FatalErrorScreen` is rendered outside `ThemeProvider` on purpose, but the lint migration in #209 changed its `Text` to `AppText`. The fallback now crashes whenever the boundary renders it.

### B. Earlier repeated fatal: invalid Android accessibility role

`12-11`, `12-13`:

```text
IllegalArgumentException: Invalid accessibility role value: group
```

Exact locations:

- `src/features/tasks/ui/TaskOutputCards.tsx:159`
- `src/features/tasks/ui/TaskOutputCards.tsx:190`

`group` is not a valid Android accessibility role. These are native view-property crashes and are not recoverable by a React error boundary.

### Ignore

The `12-17 11:19` `SIGILL` is `com.instagram.android`, not Orbit.

### Proposed smallest fix (not applied)

1. Make `FatalErrorScreen` provider-free again by using React Native `Text` instead of `AppText`.
2. Replace `accessibilityRole="group"` in `TaskOutputCards` with a valid role such as `summary`, or remove the role and keep the labels.

## 5. Bisect plan

First confirm which CI APK is installed. `versionCode` is identical across builds, so we need the CI run or commit from the user.

Ordered plan:

1. **If the APK came from `06335f4` (#216):** this is the last green main build. Wipe app data and test a fresh install. If it still crashes, the cause is stored data or the device, not a recent commit.
2. **If it came from a rerun of `9e79ede` (#217):** compare `06335f4` (green) with `9e79ede`. Only #217 changed app code after the green build; #219 is CI-only.
3. **If it came from an earlier green run:** bisect the last 15 commits in this order:
   - `e5f3280` (#203) voice adapters
   - `bf7d568` (#204) voice screen / `expo-keep-awake`
   - `923e029` (#205) real-device speech
   - `a338747` (#208) recognizer owner
   - `3e0d51b` (#209) lint/AppText migration
   - `0f848d8` (#210) composer voice split
   - `34688b4` (#211)
   - `053edff` (#212)
   - `9b3fa0d` (#213)
   - `3221697` (#214)
   - `b1fc1ad` (#215)
   - `06335f4` (#216)
   - `9e79ede` (#217)
4. For each APK: `adb uninstall com.orbit.app`, install, launch, capture `adb logcat -d -t 800`, and record whether it reaches the first screen.
5. Stop at the first APK that crashes and the previous one that does not; the delta is the suspect.

## 6. What I need

Paste the `FATAL EXCEPTION` block (Android) or the iOS crash log, and say which CI run produced the installed APK. I will map the stack to the exact file and line before changing anything.

## 7. Fix applied on `fix/fatal-screen-provider-free`

- `FatalErrorScreen` is provider-free again: plain React Native `Text`/`View`, `useColorScheme`, and `ERROR_PALETTE` in `src/platform/observability/ui/errorPalette.ts`.
- It shows the message, first stack lines, component stack, app version, Copy details and Try again.
- `FatalErrorBoundary` logs the error and component stack with `console.error`, records them in the early-startup store and resets on Try again.
- `AppText` falls back to static theme colors when no `ThemeProvider` exists; it warns once in development and never throws in release.
- Invalid Android accessibility roles were fixed:
  - `src/features/tasks/ui/TaskOutputCards.tsx` `group` -> `summary`
  - `src/app/(app)/connections.tsx` `status` -> `alert`
- A guard test derives valid roles from the installed React Native Kotlin enum and generated TypeScript types.
- Tests added: provider-free FatalErrorScreen, AppText without a provider, RootLayout provider-tree smoke test, retry-loop cap and redaction.
- Try again stops after three retries of the same error; the screen then shows only Copy details and Close the app.
- The early-startup store keeps at most 20 entries.
- Crash text is redacted for tokens, keys, emails, phone numbers, home paths, card numbers and chat content before display, logging or storage.
- `_layout.tsx` exports an expo-router `ErrorBoundary` that uses the same provider-free screen.
- The boundary now stores the thrown value in its own state and passes it to the screen as props, so the first screen render already has the error. The screen uses `useSyncExternalStore` for the global report fallback.
- When nothing is known, the screen shows the last startup stage, app and Android versions, time, and captured early-startup errors instead of “unknown”.
- The original first error is still unknown; the next phone logcat should now show it instead of the double fault.
