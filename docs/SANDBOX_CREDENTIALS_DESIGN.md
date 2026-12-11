# Sandbox credentials design (proposal, no code)

Status: design note only. Credentials are **not** part of the current
`network.fetch` PR: that fetch is unauthenticated and rejects any
`Authorization`, `Cookie` or `Proxy-Authorization` header coming from the plugin.

## Problem

A plugin needs an authenticated call, but a plugin must never hold a secret:
manifests are stored and exported, arguments are logged in traces, model output
can echo them, and the audit trail must stay hash-only.

## Design

1. **Storage**: secrets live in the Android Keystore-backed store, keyed by an
   opaque `credentialId` owned by the host. The plugin never receives the value.
2. **Visibility**: a plugin sees only the `credentialId` (and a label), listed
   from its manifest's declared `credentials` references.
3. **Injection**: the host injects the header at the last moment, inside the
   app-process fetch, and **only** when the request host is on the plugin's
   validated `networkAllowlist`. It is never injected for a redirect hop to a
   different host.
4. **Approval**: the approval is bound to the exact `credentialId` + host (and
   the URL/body hash as today). A grant for one host cannot authorize another.
5. **Redaction**: responses and audit records strip the injected header. The
   audit stores hashes and ids only.
6. **Failure**: missing, expired, revoked or mismatched credentials deny the
   fetch (fail closed); the plugin gets a structured reason, never the secret.

## Threat cases

| Case | Expected |
| --- | --- |
| plugin passes its own `Authorization` | denied |
| allowlisted host, credential for another host | denied |
| redirect to a non-allowlisted host | denied before any injection |
| credential revoked mid-flight | request denied or aborted |
| error message echoes the header | redacted |

## Non-goals

No credential UI, no rotation flow and no third-party OAuth in this note; each
would be its own reviewed change.
