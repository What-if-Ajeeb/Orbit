//! Policy-layer tests for the mediated `network.request` operation.
//!
//! Every case drives the real `dispatch_json` entry point, exactly like the
//! Kotlin bridge does. Each call uses its own plugin id so the process-wide
//! rate limiter and circuit breaker cannot leak between cases.

use orbit_sandbox_core::{default_policy, dispatch_json, validate_manifest};
use serde_json::{json, Value};
use std::sync::atomic::{AtomicUsize, Ordering};

const NOW: u64 = 1_700_000_000_000;
/// SHA-256 of "hello".
const HASH: &str = "2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824";
/// SHA-256 of "world".
const OTHER_HASH: &str = "486ea46224d1bb4fb680f34f7c9ad96a8f24ec88be73ea8e5a6c65260e9cb8a7";

fn call(method: &str, params: Value) -> Value {
    let response = dispatch_json(
        &json!({ "id": "network-fetch", "method": method, "params": params }).to_string(),
    );
    serde_json::from_str(&response).expect("dispatch returns JSON")
}

fn unique_plugin_id(tag: &str) -> String {
    static COUNTER: AtomicUsize = AtomicUsize::new(0);
    format!(
        "orbit.example.net.{tag}.{}",
        COUNTER.fetch_add(1, Ordering::Relaxed)
    )
}

fn manifest(plugin_id: &str, allowlist: &[&str]) -> Value {
    json!({
        "pluginId": plugin_id,
        "version": "1.0.0",
        "permissions": ["network.access"],
        "capabilities": [],
        "networkAllowlist": allowlist
    })
}

fn approval(resource: &str, request_id: &str) -> Value {
    json!({
        "permission": "network.access",
        "resource": resource,
        "grantedAt": NOW,
        "expiresAt": NOW + 60_000,
        "requestId": request_id
    })
}

fn authorize_with_approval(
    tag: &str,
    allowlist: &[&str],
    resource: Value,
    approval_resource: &str,
) -> Value {
    let plugin_id = unique_plugin_id(tag);
    call(
        "authorizeOperation",
        json!({
            "manifest": manifest(&plugin_id, allowlist),
            "operation": "network.request",
            "grantedPermissions": ["network.access"],
            "approval": approval(approval_resource, &format!("approval-{plugin_id}")),
            "resource": resource,
            "now": NOW
        }),
    )
}

fn authorize(tag: &str, allowlist: &[&str], url: &str) -> Value {
    authorize_with_approval(tag, allowlist, json!({ "url": url }), url)
}

fn assert_allowed(response: &Value, normalized: &str) {
    assert_eq!(response["ok"], true, "{response}");
    assert_eq!(response["result"]["decision"], "allow", "{response}");
    assert_eq!(response["result"]["reasonCode"], "allowed", "{response}");
    assert_eq!(
        response["result"]["normalizedResource"], normalized,
        "{response}"
    );
    assert_eq!(
        response["result"]["audit"]["decision"], "allow",
        "{response}"
    );
}

fn assert_denied(response: &Value, reason_code: &str) {
    assert_eq!(response["ok"], true, "{response}");
    assert_eq!(response["result"]["decision"], "deny", "{response}");
    assert_eq!(response["result"]["reasonCode"], reason_code, "{response}");
    assert_eq!(
        response["result"]["audit"]["decision"], "deny",
        "{response}"
    );
    assert_eq!(
        response["result"]["audit"]["reasonCode"], reason_code,
        "{response}"
    );
}

#[test]
fn allowlisted_host_is_allowed_for_get() {
    let response = authorize(
        "allow.get",
        &["api.example.com"],
        "HTTPS://API.Example.COM:443/v1/items?q=1#fragment",
    );

    assert_allowed(&response, "https://api.example.com:443/v1/items?q=1");
    assert_eq!(response["result"]["permission"], "network.access");
    assert!(response["result"]["approvalRequestId"]
        .as_str()
        .is_some_and(|id| id.starts_with("approval-orbit.example.net.allow.get.")));
}

#[test]
fn non_allowlisted_host_is_denied() {
    let response = authorize(
        "deny.host",
        &["api.example.com"],
        "https://other.example.com/v1/items",
    );

    assert_denied(&response, "host_not_allowlisted");
}

#[test]
fn missing_allowlist_allows_no_host() {
    let plugin_id = unique_plugin_id("no.allowlist");
    let response = call(
        "authorizeOperation",
        json!({
            "manifest": {
                "pluginId": plugin_id,
                "version": "1.0.0",
                "permissions": ["network.access"]
            },
            "operation": "network.request",
            "grantedPermissions": ["network.access"],
            "approval": approval("https://api.example.com/x", "approval-no-allowlist"),
            "resource": { "url": "https://api.example.com/x" },
            "now": NOW
        }),
    );

    assert_denied(&response, "host_not_allowlisted");
}

#[test]
fn wildcard_suffix_matches_subdomains_but_not_lookalikes() {
    let allowed = authorize("wildcard.allow", &["*.suffix"], "https://a.suffix/x");
    assert_allowed(&allowed, "https://a.suffix/x");

    let deep = authorize("wildcard.deep", &["*.suffix"], "https://b.a.suffix/x");
    assert_allowed(&deep, "https://b.a.suffix/x");

    // No dot boundary: the host merely ends with the same characters.
    let lookalike = authorize("wildcard.lookalike", &["*.suffix"], "https://evilsuffix/x");
    assert_denied(&lookalike, "host_not_allowlisted");

    // Suffix in the middle of a longer, unrelated host.
    let misplaced = authorize(
        "wildcard.misplaced",
        &["*.suffix"],
        "https://suffix.evil.com/x",
    );
    assert_denied(&misplaced, "host_not_allowlisted");

    // A wildcard is subdomains only; the apex must match an exact entry.
    let apex = authorize("wildcard.apex", &["*.suffix"], "https://suffix/x");
    assert_denied(&apex, "host_not_allowlisted");
}

#[test]
fn non_get_without_body_hash_is_denied() {
    let response = authorize_with_approval(
        "post.no.hash",
        &["api.example.com"],
        json!({ "url": "https://api.example.com/items", "method": "POST" }),
        "https://api.example.com/items",
    );

    assert_denied(&response, "body_hash_required");
}

#[test]
fn non_get_with_matching_body_hash_is_allowed() {
    let url = "https://api.example.com/items";
    let response = authorize_with_approval(
        "post.matching.hash",
        &["api.example.com"],
        json!({ "url": url, "method": "POST", "bodyHash": HASH }),
        &format!("{url}#{HASH}"),
    );

    assert_allowed(&response, url);
}

#[test]
fn non_get_with_mismatched_body_hash_is_denied() {
    let url = "https://api.example.com/items";
    let response = authorize_with_approval(
        "post.mismatched.hash",
        &["api.example.com"],
        json!({ "url": url, "method": "PATCH", "bodyHash": HASH }),
        &format!("{url}#{OTHER_HASH}"),
    );

    assert_denied(&response, "approval_resource_mismatch");
}

#[test]
fn private_loopback_and_ipv4_mapped_hosts_are_denied() {
    for (index, url) in [
        "https://localhost/secret",
        "https://127.0.0.1/secret",
        "https://10.0.0.5/secret",
        "https://172.16.0.1/secret",
        "https://169.254.169.254/latest/meta-data",
        "https://[::1]/secret",
        "https://[::ffff:127.0.0.1]/secret",
        "https://[::ffff:169.254.169.254]/latest/meta-data",
    ]
    .iter()
    .enumerate()
    {
        let response = authorize(&format!("private.host{index}"), &[], url);
        assert_denied(&response, "private_host_not_allowed");
    }
}

#[test]
fn malformed_params_are_denied_without_panicking() {
    // Wrong JSON types never reach the policy code.
    for (index, resource) in [
        json!({ "url": 42 }),
        json!({ "url": "https://api.example.com/x", "method": 42 }),
        json!({ "url": "https://api.example.com/x", "bodyHash": ["not-a-string"] }),
    ]
    .into_iter()
    .enumerate()
    {
        let response = authorize_with_approval(
            &format!("malformed.type{index}"),
            &["api.example.com"],
            resource,
            "https://api.example.com/x",
        );
        assert_eq!(response["ok"], false, "{response}");
        assert_eq!(response["error"]["code"], "invalid_params", "{response}");
    }

    // Well-formed JSON that the policy rejects, each with a stable code.
    let cases = [
        (json!({}), "missing_resource"),
        (json!({ "url": "" }), "invalid_url"),
        (
            json!({ "url": "https://api.example.com/\u{0}" }),
            "invalid_url",
        ),
        (
            json!({ "url": format!("https://api.example.com/{}", "a".repeat(3_000)) }),
            "url_too_long",
        ),
        (
            json!({ "url": "https://api.example.com/x", "path": "orbit/a.txt" }),
            "unexpected_resource_field",
        ),
        (
            json!({ "url": "https://api.example.com/x", "method": "TRACE" }),
            "invalid_method",
        ),
        (
            json!({ "url": "https://api.example.com/x", "method": "GET", "bodyHash": HASH }),
            "unexpected_resource_field",
        ),
        (
            json!({ "url": "https://api.example.com/x", "method": "POST", "bodyHash": "zz" }),
            "body_hash_invalid",
        ),
        (
            json!({ "url": "https://api.example.com/x", "method": "POST", "bodyHash": HASH.to_uppercase() }),
            "body_hash_invalid",
        ),
    ];

    for (index, (resource, reason_code)) in cases.into_iter().enumerate() {
        let response = authorize_with_approval(
            &format!("malformed.policy{index}"),
            &["api.example.com"],
            resource,
            &format!("https://api.example.com/x#{HASH}"),
        );
        assert_denied(&response, reason_code);
    }
}

#[test]
fn network_request_requires_the_network_access_permission() {
    let plugin_id = unique_plugin_id("no.permission");
    let response = call(
        "authorizeOperation",
        json!({
            "manifest": {
                "pluginId": plugin_id,
                "version": "1.0.0",
                "permissions": ["files.read"],
                "networkAllowlist": ["api.example.com"]
            },
            "operation": "network.request",
            "grantedPermissions": ["network.access"],
            "approval": approval("https://api.example.com/x", "approval-no-permission"),
            "resource": { "url": "https://api.example.com/x" },
            "now": NOW
        }),
    );

    assert_denied(&response, "permission_not_declared");
}

fn manifest_with(allowlist: Value) -> Value {
    json!({
        "pluginId": "orbit.example.manifest",
        "version": "1.0.0",
        "permissions": ["network.access"],
        "networkAllowlist": allowlist
    })
}

#[test]
fn manifest_accepts_a_bounded_network_allowlist() {
    let report = validate_manifest(
        &manifest_with(json!(["api.example.com", "*.cdn.example.com"])),
        &default_policy(),
    );
    assert!(report.ok, "{:?}", report.errors);

    // Boundaries: 32 entries and one 253-byte hostname are still accepted.
    let entries: Vec<String> = (0..32)
        .map(|index| format!("host{index}.example.com"))
        .collect();
    let report = validate_manifest(&manifest_with(json!(entries)), &default_policy());
    assert!(report.ok, "{:?}", report.errors);

    let label63 = "a".repeat(63);
    let host253 = format!("{label63}.{label63}.{label63}.{}", "a".repeat(61));
    assert_eq!(host253.len(), 253);
    let report = validate_manifest(&manifest_with(json!([host253])), &default_policy());
    assert!(report.ok, "{:?}", report.errors);
}

#[test]
fn manifest_rejects_invalid_network_allowlist_entries() {
    for entry in [
        "https://example.com",
        "example.com/path",
        "example.com:443",
        "user@example.com",
        "Example.com",
        "*",
        "*.",
        "a.*.com",
        "example.com?q=1",
        "example.com#fragment",
        "example.com\\path",
        "exa mple.com",
    ] {
        let report = validate_manifest(&manifest_with(json!([entry])), &default_policy());
        assert!(!report.ok, "entry {entry:?} should be rejected");
        assert!(
            report
                .errors
                .iter()
                .any(|error| error.contains("networkAllowlist")),
            "entry {entry:?}: {:?}",
            report.errors
        );
    }

    for allowlist in [json!("api.example.com"), json!([42]), json!([null])] {
        let report = validate_manifest(&manifest_with(allowlist.clone()), &default_policy());
        assert!(!report.ok, "allowlist {allowlist} should be rejected");
    }
}

#[test]
fn manifest_rejects_oversized_network_allowlists() {
    let too_many: Vec<String> = (0..33)
        .map(|index| format!("host{index}.example.com"))
        .collect();
    let report = validate_manifest(&manifest_with(json!(too_many)), &default_policy());
    assert!(!report.ok);
    assert!(
        report
            .errors
            .iter()
            .any(|error| error.contains("limit is 32")),
        "{:?}",
        report.errors
    );

    let label63 = "a".repeat(63);
    let host254 = format!("{label63}.{label63}.{label63}.{}", "a".repeat(62));
    assert_eq!(host254.len(), 254);
    let report = validate_manifest(&manifest_with(json!([host254])), &default_policy());
    assert!(!report.ok);
}

#[test]
fn manifest_validation_report_audits_rejected_allowlist_entries() {
    let response = call(
        "validateManifest",
        json!({ "manifest": manifest_with(json!(["https://example.com"])) }),
    );

    assert_eq!(response["result"]["ok"], false, "{response}");
    assert_eq!(
        response["result"]["audit"]["decision"], "deny",
        "{response}"
    );
    assert!(
        response["result"]["errors"]
            .as_array()
            .is_some_and(|errors| errors.iter().any(|error| error
                .as_str()
                .unwrap_or_default()
                .contains("networkAllowlist"))),
        "{response}"
    );
}

#[test]
fn describe_reports_the_network_limits() {
    let response = call("describe", json!({}));
    let limits = &response["result"]["limits"];

    assert_eq!(limits["maxNetworkRedirects"], 5, "{response}");
    assert_eq!(limits["maxNetworkResponseBytes"], 1024 * 1024, "{response}");
    assert_eq!(limits["networkTimeoutMs"], 20_000, "{response}");
    assert_eq!(
        limits["allowedNetworkContentTypes"],
        json!(["text/plain", "text/markdown", "application/json"]),
        "{response}"
    );
    assert_eq!(limits["maxNetworkAllowlistEntries"], 32, "{response}");
}
