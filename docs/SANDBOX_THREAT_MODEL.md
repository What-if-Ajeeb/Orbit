# ORBIT Sandbox threat model

Status: **proposal for approval**. Scope: the Android-only mobile sandbox
(`sandbox-core` Rust, `modules/orbit-mobile-sandbox` Kotlin, `src/engine/sandbox` TS,
the reviewed `orbit.builtin.sandbox` plugin). It never executes guest code.

Assets: app-private files under `filesDir`, network reach of the app process,
approval integrity, the hash-only audit trail, and availability of the UI.

Trust boundary: the Rust core is policy; Kotlin enforces; the isolated service has
no file or network access. The agent/plugin is untrusted input to the policy.

| # | Threat | Example | Current mitigation (code) | Gap / planned (Sandbox v2) |
| --- | --- | --- | --- | --- |
| 1 | Path traversal | `../../databases/orbit.db` | Rust normalizes and rejects `..`, absolute paths, encoded separators; Kotlin canonical containment under `filesDir` | Property/fuzz tests; fd-based open |
| 2 | Symlink / TOCTOU | swap a checked file for a symlink before open | Kotlin canonical check, regular-file check, then `FileInputStream(file)` by **path** | **Real gap**: open by descriptor with `O_NOFOLLOW` and re-check containment on the opened fd |
| 3 | Unicode normalization | `..\u2215`, NFC vs NFD names | Rust segment validation (byte limits per segment); no explicit NFC/NFD handling found | Add normalization before comparison + tests |
| 4 | Percent-encoding | `%2e%2e%2f` | Rust rejects encoded separators in paths; URLs parsed before host checks | Fuzz both encoders |
| 5 | Null bytes / control chars | `a\u0000../../x` | Rust string validation rejects unknown/invalid fields | Explicit control-char tests |
| 6 | SSRF | `http://127.0.0.1`, `169.254.169.254`, `[::1]`, `::ffff:127.0.0.1` | Rust network validator rejects non-HTTPS and private ranges; the isolated service has no network | Confirm IPv4-mapped IPv6, link-local, metadata, DNS pinning; fetch only after A+B |
| 7 | DNS rebinding | allowlisted host resolves to a private IP | No fetch exists today | Resolve once, pin the IP, re-validate every hop |
| 8 | Redirects | 302 to a private host | No fetch exists today | Re-validate each hop, max N, HTTPS only |
| 9 | Oversized input | 64 KB+ envelope, 256 KB+ file | `MAX_ENVELOPE_BYTES` 64 KiB, `max_file_bytes` 256 KiB, 200k tool content cap | Fuzz for OOM/hang; streaming caps |
| 10 | Approval replay | reuse evidence for another path/URL | Approval bound to the normalized resource; one-time grants; tests | Constant-time token compare, TTL, one-time use |
| 11 | Binder death | service process killed | Binding kept after death, `onBindingDied`/`onNullBinding` handled, queued calls fail (CHANGELOG) | Regression tests; idle unbind without leaks |
| 12 | JNI panic | malformed JSON reaches Rust | `catch_unwind` at the FFI boundary; invalid input returns an error | Keep the catch; fuzz `dispatch_json` |
| 13 | Policy bypass via Kotlin | Kotlin deciding allow | Service forwards only; Rust returns the decision | CI invariant test forbidding policy in Kotlin |
| 14 | Guest code execution | `eval`, shell, WASM | No process/exec/fs/net APIs in the Rust core; no `Runtime`/`ProcessBuilder` in the isolated service; no execution-shaped tools | CI invariant test that fails if an exec-like API appears |
| 15 | Audit tampering / leakage | raw paths in logs | Hash-only audit records per the docs (not re-verified in this pass) | Verify the writer redacts; batched async writes |

Residual risk: this is a policy and process boundary, not isolation from the
Android kernel, Binder or a compromised device.
