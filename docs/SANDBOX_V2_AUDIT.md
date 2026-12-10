# Sandbox v2 - Step 0 audit

Status: **awaiting approval**. No feature code written.

Environment note: this container has **no Android device or emulator, no JDK and no
Android SDK**. The device baseline (warm/cold p50/p95/p99 for describe,
validate_path, authorize_operation, read_file; Perfetto main-thread time; dumpsys
memory; .so size per ABI; APK and cold-start deltas) **cannot be measured here** and
is listed as unverified. Everything below comes from source and tests.

## Code inventory (measured)

| Area | Fact |
| --- | --- |
| `sandbox-core` | one `src/lib.rs`, 1,709 lines; 26 integration tests in `tests/policy_tests.rs`; deps `jni 0.22.4`, `serde`, `serde_json`; release profile `opt-level="s"`, LTO, `codegen-units=1`, strip |
| Rust exec surface | none: no `std::process`, `Command`, `spawn`, `eval`, `wasm` (the `"eval"` string is a denied manifest key) |
| Rust IO surface | none: no `std::fs`, `File`, `std::net`, `TcpStream`, HTTP client |
| Kotlin module | 712 lines in 4 files (`OrbitMobileSandboxModule`, `OrbitSandboxService`, `SandboxNative`, `SandboxProtocol`) |
| Isolated service | no `java.io`, `java.net`, `File`, `Socket`, `ProcessBuilder`, `Runtime` |
| TS sandbox | 1,547 lines including tests (`manager`, `adapters`, `native(.android)`, `mcp-fetch`, `types`) |
| Plugin tools | `sandbox_policy`, `sandbox_validate_manifest`, `sandbox_check_permission`, `sandbox_validate_path`, `sandbox_validate_network`, `sandbox_validate_request`, `sandbox_authorize_operation`, `sandbox_read_file` |

## Docs vs reality

Verdicts: **confirmed** (code/test evidence), **partial** (true with a caveat),
**unverified** (not checked in this pass, no counter-evidence), **refuted**.

| Claim (doc) | Verdict | Evidence |
| --- | --- | --- |
| Never executes guest code (all 3 docs) | **confirmed** | no process/exec/fs/net APIs in the Rust core; no `Runtime`/`ProcessBuilder` in the isolated service; no execution-shaped tools |
| Isolated service has no file or network access (MOBILE_SANDBOX, PLUGIN_SECURITY) | **confirmed** | no `java.io`/`java.net` in the service source |
| Rust decides policy, Kotlin enforces (all 3) | **confirmed** | service only forwards envelopes; Kotlin read happens in the app process after a Rust allow |
| `sandbox_read_file` is the only production op that touches a resource | **confirmed** | tool inventory above; MCP fetch stays host-side |
| Read is bounded to 256 KiB, UTF-8, app-private | **confirmed** | `max_file_bytes: 256 * 1024` in Rust and `DEFAULT_MAX_FILE_BYTES` in Kotlin; UTF-8 decode in the read path |
| "no symlinks" / canonical containment | **partial** | Kotlin canonicalizes and checks containment, then opens `FileInputStream(file)` **by path**: a symlink swap between check and open (TOCTOU) is still possible, and there is no `O_NOFOLLOW` |
| Approval is resource-bound and cannot be replayed | **confirmed** | `evaluate_approval_resource` + hash binding; policy tests cover resource-bound approvals |
| Invalid paths rejected before the approval prompt | **partial** | manager orchestrates validate then approval; the ordering is per tool, not re-read for every tool in this pass |
| Audit is hash-only and every decision is audited | **unverified** | the audit writer was not re-read in this pass; no counter-evidence |
| Fail closed on unavailable/malformed/expired/disconnected/timeout | **partial** | binding-death handling is documented in the CHANGELOG and covered by tests; per-operation timeouts are still one 15 s constant |
| `describe` reports every enforced limit | **confirmed** | `max_envelope_bytes`, `max_file_bytes` in `default_policy()` |
| Plugin platform has no downloaded code / no hook execution (PLUGIN_SECURITY) | **confirmed** | no code loader; legacy hook execution throws |

No claim was **refuted** outright; the two material weaknesses are the read-path
TOCTOU/no-`O_NOFOLLOW` and the unverified audit writer.

## Proposed numeric targets (no device baseline available)

These are proposals for approval. Latency targets are marked **pending device** and
will be re-based once a release build is measured on hardware.

| Target | Proposal | How it is measured |
| --- | --- | --- |
| Main-thread sandbox work | **0 ms** in callbacks (all work off the JS/main thread) | Perfetto on device; a Kotlin HandlerThread test |
| Warm describe/validate_path p95 | **< 5 ms** on a mid-range device (pending) | Benchmark harness |
| Warm authorize_operation p95 | **< 10 ms** (pending) | Benchmark harness |
| Cold first call | **< 150 ms** including bind (pending) | Benchmark harness |
| Rust hot-path allocations | **0 heap allocations** for a valid describe/validate_path envelope | Test allocator in Rust |
| `.so` size per ABI | **<= today's size** | CI check |
| Leaked service bindings | **0** after process death / idle unbind | Kotlin test |
| Fuzz/property budget | **>= 1,000,000 cases per target**, 0 panic/OOM/hang | proptest or cargo-fuzz |
| File read | **0** TOCTOU windows (fd-based open, `O_NOFOLLOW`) | Code review + tests |

## Benchmark harness plan (PR 1, harness only)

- Rust: `criterion` benches for `dispatch_json` (describe, validate_path, validate_network,
  authorize) and the path/URL validators (the task explicitly asks for criterion; adding
  it is a dev-dependency decision to confirm).
- JS: a timing harness script that calls the TS manager against a mocked transport
  (no device needed) for regression deltas between commits.
- Kotlin: a HandlerThread timing test for call dispatch (JVM only).
- No production behavior changes in PR 1.

## What I could not verify

Device latency/percentiles, main-thread time, memory, APK size and cold start (no
device/JDK/SDK here); the audit writer's redaction (not read this pass).

## PR 2 notes (perf)

- **`panic = "abort"` rejected**: the JNI entry relies on `std::panic::catch_unwind`
  (`sandbox-core/src/lib.rs:1706`). With abort-on-panic the catch cannot run and a
  panic would kill the isolated process instead of returning a deny. The unwind
  profile stays.
- **Size reference (host only)**: x86_64 Linux `liborbit_sandbox_core.so` is
  67,520 bytes with the current release profile (`opt-level="s"`, LTO,
  `codegen-units=1`, strip). Per-ABI Android sizes need the NDK build.
- **Clippy gate**: fixed the three pre-existing lints; `cargo clippy -- -D warnings`
  is green.
