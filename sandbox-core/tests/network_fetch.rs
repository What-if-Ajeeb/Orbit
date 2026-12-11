//! Policy-layer tests for the mediated `network.request` operation.
//!
//! Every case drives the real `dispatch_json` entry point, exactly like the
//! Kotlin bridge does. Each call uses its own plugin id so the process-wide
//! rate limiter and circuit breaker cannot leak between cases.

use orbit_sandbox_core::{default_policy, dispatch_json, validate_manifest};
use proptest::prelude::*;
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

// ---------------------------------------------------------------------------
// SSRF blocklist
// ---------------------------------------------------------------------------

#[test]
fn ipv4_non_global_ranges_are_denied() {
    for (index, url) in [
        // 0.0.0.0/8
        "https://0.0.0.0/",
        "https://0.255.255.255/",
        // 127.0.0.0/8
        "https://127.0.0.1/",
        "https://127.255.255.255/",
        // 10.0.0.0/8
        "https://10.0.0.5/",
        // 172.16.0.0/12
        "https://172.16.0.1/",
        "https://172.31.255.255/",
        // 192.168.0.0/16
        "https://192.168.0.1/",
        // 100.64.0.0/10 (CGNAT)
        "https://100.64.0.1/",
        "https://100.127.255.255/",
        // 169.254.0.0/16, including cloud metadata
        "https://169.254.169.254/latest/meta-data",
        // 192.0.0.0/24
        "https://192.0.0.1/",
        // 192.0.2.0/24
        "https://192.0.2.1/",
        // 198.18.0.0/15
        "https://198.18.0.1/",
        "https://198.19.255.255/",
        // 198.51.100.0/24
        "https://198.51.100.1/",
        // 203.0.113.0/24
        "https://203.0.113.1/",
        // 224.0.0.0/4 multicast
        "https://224.0.0.1/",
        "https://239.255.255.255/",
        // 240.0.0.0/4 reserved and the limited broadcast
        "https://240.0.0.1/",
        "https://255.255.255.255/",
    ]
    .iter()
    .enumerate()
    {
        let response = authorize(&format!("ipv4.blocked{index}"), &[], url);
        assert_denied(&response, "private_host_not_allowed");
    }

    // The first address outside each blocked range stays allowed, so the
    // blocklist never widens past its prefixes.
    for host in [
        "1.1.1.1",
        "8.8.8.8",
        "93.184.216.34",
        "100.63.255.255",
        "100.128.0.0",
        "126.255.255.255",
        "128.0.0.1",
        "172.15.255.255",
        "172.32.0.0",
        "198.17.255.255",
        "198.20.0.0",
        "198.51.99.255",
        "198.51.101.0",
        "203.0.112.255",
        "203.0.114.0",
        "223.255.255.255",
    ] {
        let url = format!("https://{host}/x");
        let response = authorize(&format!("ipv4.allowed.{host}"), &[host], &url);
        assert_allowed(&response, &url);
    }
}

#[test]
fn ipv6_non_global_ranges_are_denied() {
    for (index, url) in [
        // :: and ::1
        "https://[::]/",
        "https://[::1]/",
        // fc00::/7
        "https://[fc00::1]/",
        "https://[fdff:ffff::1]/",
        // fe80::/10
        "https://[fe80::1]/",
        "https://[febf:ffff::1]/",
        // ::ffff:0:0/96 with a private embedded IPv4
        "https://[::ffff:127.0.0.1]/",
        "https://[::ffff:10.0.0.1]/",
        "https://[::ffff:169.254.169.254]/latest/meta-data",
        // 64:ff9b::/96 (NAT64) with a private embedded IPv4
        "https://[64:ff9b::7f00:1]/",
        "https://[64:ff9b::a00:1]/",
        // 2002::/16 (6to4) with a private embedded IPv4
        "https://[2002:7f00:1::]/",
        "https://[2002:a00:1::]/",
        // 2001::/32 (Teredo)
        "https://[2001::1]/",
        "https://[2001:0:4136:e378:8000:63bf:3fff:fdd2]/",
        // ff00::/8 multicast
        "https://[ff02::1]/",
    ]
    .iter()
    .enumerate()
    {
        let response = authorize(&format!("ipv6.blocked{index}"), &[], url);
        assert_denied(&response, "private_host_not_allowed");
    }

    // Public unicast stays allowed, including tunnel forms that embed a
    // public IPv4 address.
    for url in [
        "https://[2606:4700:4700::1111]/",
        "https://[2001:4860:4860::8888]/",
        "https://[::ffff:8.8.8.8]/",
        "https://[64:ff9b::808:808]/",
        "https://[2002:808:808::]/",
    ] {
        let response = call("validateNetwork", json!({ "url": url }));
        assert_eq!(response["result"]["ok"], true, "{url}: {response}");
    }

    // The port still has to be valid on a bracketed literal.
    let response = authorize("ipv6.port", &[], "https://[::1]:443/");
    assert_denied(&response, "private_host_not_allowed");
}

#[test]
fn reserved_hostname_suffixes_are_denied_even_when_allowlisted() {
    let cases: [(&[&str], &str); 10] = [
        (&["localhost"], "https://localhost/x"),
        (&["*.localhost"], "https://api.localhost/x"),
        (&["*.local"], "https://printer.local/x"),
        (&["*.local"], "https://printer.local./x"),
        (&["local"], "https://local/x"),
        (&["*.internal"], "https://metadata.google.internal/x"),
        (
            &["metadata.google.internal"],
            "https://metadata.google.internal/x",
        ),
        (&["internal"], "https://internal/x"),
        (&["localhost"], "https://localhost./x"),
        (&["*.local"], "https://PRINTER.LOCAL/x"),
    ];

    for (index, (allowlist, url)) in cases.iter().enumerate() {
        // Uppercase allowlist entries are invalid manifests, not allowlisted
        // hosts; keep those cases on the deny path either way.
        let response = authorize(&format!("reserved.suffix{index}"), allowlist, url);
        assert_denied(&response, "private_host_not_allowed");
    }
}

#[test]
fn single_label_intranet_hosts_need_an_explicit_allowlist() {
    let allowed = authorize("single.label.allowed", &["intranet"], "https://intranet/x");
    assert_allowed(&allowed, "https://intranet/x");

    let denied = authorize(
        "single.label.denied",
        &["api.example.com"],
        "https://intranet/x",
    );
    assert_denied(&denied, "host_not_allowlisted");
}

#[test]
fn non_canonical_ipv4_spellings_are_classified_before_the_range_check() {
    for (index, url) in [
        // Decimal single-component form of 127.0.0.1.
        "https://2130706433/",
        // Octal and hex parts.
        "https://0177.0.0.1/",
        "https://0x7f.0.0.1/",
        "https://0x7f000001/",
        "https://017700000001/",
        // Short forms.
        "https://127.1/",
        "https://127.0.1/",
        "https://0x7f.1/",
        // Octal spelling that Java's all-decimal resolver reads as loopback.
        "https://0127.0.0.1/",
    ]
    .iter()
    .enumerate()
    {
        let response = authorize(&format!("ipv4.noncanonical{index}"), &[], url);
        assert_denied(&response, "private_host_not_allowed");
    }
}

#[test]
fn userinfo_in_urls_is_rejected() {
    for (index, url) in [
        "https://user:pass@example.com/",
        "https://user@example.com/",
        "https://example.com@127.0.0.1/",
        "https://127.0.0.1:443@example.com/",
    ]
    .iter()
    .enumerate()
    {
        let response = authorize(&format!("userinfo{index}"), &["example.com"], url);
        assert_denied(&response, "userinfo_not_allowed");
    }
}

#[test]
fn idn_and_homoglyph_hosts_are_handled() {
    // IDNA dot variants canonicalize to '.', so the private reading wins.
    for (index, url) in [
        "https://127\u{3002}0\u{3002}0\u{3002}1/",
        "https://127\u{ff0e}0\u{ff0e}0\u{ff0e}1/",
        "https://127\u{ff61}0\u{ff61}0\u{ff61}1/",
    ]
    .iter()
    .enumerate()
    {
        let response = authorize(&format!("idn.dot{index}"), &[], url);
        assert_denied(&response, "private_host_not_allowed");
    }

    // A homoglyph dot on a public name normalizes to the ASCII host.
    let response = call(
        "validateNetwork",
        json!({ "url": "https://Example\u{3002}COM/x" }),
    );
    assert_eq!(response["result"]["ok"], true, "{response}");
    assert_eq!(
        response["result"]["normalizedUrl"], "https://example.com/x",
        "{response}"
    );

    // Punycode labels are refused, never decoded, even when the allowlist
    // would match the surrounding suffix.
    for (index, url) in [
        "https://xn--80ak6aa92e.com/",
        "https://xn--e1afmkfd.example.com/",
        "https://XN--80AK6AA92E.com/",
    ]
    .iter()
    .enumerate()
    {
        let response = authorize(&format!("idn.punycode{index}"), &["*.example.com"], url);
        assert_denied(&response, "invalid_url");
    }

    // A non-ASCII homoglyph label is rejected by hostname validation.
    let response = authorize(
        "idn.homoglyph",
        &["example.com"],
        "https://\u{0435}xample.com/",
    );
    assert_denied(&response, "invalid_url");
}

#[test]
fn trailing_dot_hosts_normalize_to_the_same_host() {
    let response = call("validateNetwork", json!({ "url": "https://example.com./x" }));
    assert_eq!(response["result"]["ok"], true, "{response}");
    assert_eq!(
        response["result"]["normalizedUrl"], "https://example.com/x",
        "{response}"
    );

    let allowed = authorize(
        "trailing.dot",
        &["example.com"],
        "https://example.com.:443/x",
    );
    assert_allowed(&allowed, "https://example.com:443/x");

    // A private host stays private with or without the FQDN dot.
    for (index, url) in ["https://localhost./x", "https://127.0.0.1./x"]
        .iter()
        .enumerate()
    {
        let response = authorize(&format!("trailing.dot.private{index}"), &[], url);
        assert_denied(&response, "private_host_not_allowed");
    }

    // Only one trailing dot is an FQDN marker; a second one is an empty label.
    let response = authorize(
        "trailing.dot.double",
        &["example.com"],
        "https://example.com../x",
    );
    assert_denied(&response, "invalid_url");
}

#[test]
fn ports_are_validated_and_non_default_ports_are_allowed() {
    // Every port in 1..=65535 is allowed on an allowlisted host; 443 is only
    // the HTTPS default and is not special-cased.
    for port in [1, 80, 443, 8443, 65535] {
        let url = format!("https://api.example.com:{port}/x");
        let response = authorize(&format!("port.allowed{port}"), &["api.example.com"], &url);
        assert_allowed(&response, &url);
    }

    for (index, port) in ["0", "65536", "99999", "abc", "", "+443", "-1", "443.0"]
        .iter()
        .enumerate()
    {
        let url = format!("https://api.example.com:{port}/x");
        let response = authorize(&format!("port.denied{index}"), &["api.example.com"], &url);
        assert_denied(&response, "invalid_url");
    }
}

// ---------------------------------------------------------------------------
// Resolved-address pinning
// ---------------------------------------------------------------------------

fn authorize_resolved(tag: &str, allowlist: &[&str], url: &str, resolved: Value) -> Value {
    authorize_with_approval(
        tag,
        allowlist,
        json!({ "url": url, "resolvedAddresses": resolved }),
        url,
    )
}

#[test]
fn resolved_public_addresses_are_allowed() {
    for (index, address) in [
        "93.184.216.34",
        "8.8.8.8",
        "2606:4700:4700::1111",
        // IPv4-mapped and tunnel forms that embed a public IPv4 stay allowed.
        "::ffff:8.8.8.8",
        "64:ff9b::808:808",
        "2002:808:808::",
    ]
    .iter()
    .enumerate()
    {
        let response = authorize_resolved(
            &format!("resolved.public{index}"),
            &["api.example.com"],
            "https://api.example.com/x",
            json!([address]),
        );
        assert_allowed(&response, "https://api.example.com/x");
    }
}

#[test]
fn resolved_blocked_addresses_are_denied() {
    for (index, address) in [
        // private
        "10.0.0.5",
        "172.16.0.1",
        "192.168.1.1",
        // loopback
        "127.0.0.1",
        "::1",
        // link-local and cloud metadata
        "169.254.169.254",
        "fe80::1",
        // CGNAT
        "100.64.0.1",
        // TEST-NET
        "192.0.2.1",
        // multicast and reserved
        "224.0.0.1",
        "255.255.255.255",
        // unique local
        "fc00::1",
        // embedded IPv4: mapped, 6to4, NAT64 and Teredo
        "::ffff:127.0.0.1",
        "2002:7f00:1::",
        "64:ff9b::7f00:1",
        "2001::1",
    ]
    .iter()
    .enumerate()
    {
        let response = authorize_resolved(
            &format!("resolved.blocked{index}"),
            &["api.example.com"],
            "https://api.example.com/x",
            json!([address]),
        );
        assert_denied(&response, "resolved_address_not_allowed");
    }
}

#[test]
fn one_blocked_resolved_address_denies_the_whole_request() {
    let response = authorize_resolved(
        "resolved.mixed",
        &["api.example.com"],
        "https://api.example.com/x",
        json!(["93.184.216.34", "8.8.8.8", "127.0.0.1"]),
    );

    assert_denied(&response, "resolved_address_not_allowed");
}

#[test]
fn empty_resolved_addresses_are_allowed() {
    // Nothing resolved yet: the hostname checks above still apply.
    let response = authorize_resolved(
        "resolved.empty",
        &["api.example.com"],
        "https://api.example.com/x",
        json!([]),
    );

    assert_allowed(&response, "https://api.example.com/x");
}

#[test]
fn non_https_urls_still_deny_with_resolved_addresses() {
    let response = authorize_resolved(
        "resolved.http",
        &["api.example.com"],
        "http://api.example.com/x",
        json!(["8.8.8.8"]),
    );

    assert_denied(&response, "scheme_not_allowed");
}

#[test]
fn resolved_addresses_must_be_literal_addresses() {
    for (index, entry) in [
        // hostnames
        "api.example.com",
        "localhost",
        // CIDR
        "10.0.0.1/8",
        // port
        "10.0.0.1:443",
        // brackets
        "[::1]",
        // zone id
        "fe80::1%eth0",
        // empty and padded
        "",
        " 8.8.8.8",
    ]
    .iter()
    .enumerate()
    {
        let response = authorize_resolved(
            &format!("resolved.invalid{index}"),
            &["api.example.com"],
            "https://api.example.com/x",
            json!([entry]),
        );
        assert_denied(&response, "resolved_address_invalid");
    }
}

#[test]
fn resolved_addresses_are_capped_at_sixteen() {
    let exactly: Vec<String> = (0..16).map(|index| format!("1.1.1.{index}")).collect();
    let response = authorize_resolved(
        "resolved.limit.ok",
        &["api.example.com"],
        "https://api.example.com/x",
        json!(exactly),
    );
    assert_allowed(&response, "https://api.example.com/x");

    let too_many: Vec<String> = (0..17).map(|index| format!("1.1.1.{index}")).collect();
    let response = authorize_resolved(
        "resolved.limit.too.many",
        &["api.example.com"],
        "https://api.example.com/x",
        json!(too_many),
    );
    assert_denied(&response, "resolved_address_invalid");
}

#[test]
fn resolved_addresses_are_rejected_for_other_operations() {
    let plugin_id = unique_plugin_id("resolved.file");
    let response = call(
        "authorizeOperation",
        json!({
            "manifest": {
                "pluginId": plugin_id,
                "version": "1.0.0",
                "permissions": ["files.read"],
                "capabilities": []
            },
            "operation": "file.read",
            "grantedPermissions": ["files.read"],
            "approval": {
                "permission": "files.read",
                "resource": "orbit/a.txt",
                "grantedAt": NOW,
                "expiresAt": NOW + 60_000,
                "requestId": "approval-resolved-file"
            },
            "resource": { "path": "orbit/a.txt", "resolvedAddresses": ["8.8.8.8"] },
            "now": NOW
        }),
    );

    assert_denied(&response, "unexpected_resource_field");
}

#[test]
fn malformed_resolved_address_types_are_rejected_without_panicking() {
    for (index, resolved) in [
        json!("8.8.8.8"),
        json!([42]),
        json!([null]),
        json!({ "address": "8.8.8.8" }),
        json!([["8.8.8.8"]]),
    ]
    .into_iter()
    .enumerate()
    {
        let response = authorize_with_approval(
            &format!("resolved.malformed{index}"),
            &["api.example.com"],
            json!({ "url": "https://api.example.com/x", "resolvedAddresses": resolved }),
            "https://api.example.com/x",
        );
        assert_eq!(response["ok"], false, "{response}");
        assert_eq!(response["error"]["code"], "invalid_params", "{response}");
    }
}

// ---------------------------------------------------------------------------
// Redirect hops
// ---------------------------------------------------------------------------

#[test]
fn hop_with_a_valid_approval_to_a_second_allowlisted_host_is_allowed() {
    let response = authorize_with_approval(
        "hop.allowed",
        &["api.example.com", "cdn.example.com"],
        json!({ "url": "https://cdn.example.com/asset.js", "hop": true }),
        "https://api.example.com/items",
    );

    assert_allowed(&response, "https://cdn.example.com/asset.js");
    assert_eq!(response["result"]["audit"]["hop"], true, "{response}");
}

#[test]
fn non_get_hop_with_a_body_hash_is_allowed() {
    let url = "https://cdn.example.com/asset.js";
    let response = authorize_with_approval(
        "hop.post.hash",
        &["api.example.com", "cdn.example.com"],
        json!({ "url": url, "method": "POST", "bodyHash": HASH, "hop": true }),
        &format!("https://api.example.com/items#{HASH}"),
    );

    assert_allowed(&response, url);
}

#[test]
fn non_get_hop_still_requires_the_body_hash() {
    let response = authorize_with_approval(
        "hop.post.no.hash",
        &["api.example.com", "cdn.example.com"],
        json!({ "url": "https://cdn.example.com/asset.js", "method": "POST", "hop": true }),
        "https://api.example.com/items",
    );

    assert_denied(&response, "body_hash_required");
    assert_eq!(response["result"]["audit"]["hop"], true, "{response}");
}

#[test]
fn hop_without_approval_is_denied() {
    let plugin_id = unique_plugin_id("hop.no.approval");
    let response = call(
        "authorizeOperation",
        json!({
            "manifest": manifest(&plugin_id, &["api.example.com", "cdn.example.com"]),
            "operation": "network.request",
            "grantedPermissions": ["network.access"],
            "resource": { "url": "https://cdn.example.com/asset.js", "hop": true },
            "now": NOW
        }),
    );

    assert_denied(&response, "approval_required");
    assert_eq!(response["result"]["audit"]["hop"], true, "{response}");
}

#[test]
fn hop_with_an_expired_approval_is_denied() {
    let plugin_id = unique_plugin_id("hop.expired");
    let response = call(
        "authorizeOperation",
        json!({
            "manifest": manifest(&plugin_id, &["api.example.com", "cdn.example.com"]),
            "operation": "network.request",
            "grantedPermissions": ["network.access"],
            "approval": {
                "permission": "network.access",
                "resource": "https://api.example.com/items",
                "grantedAt": NOW - 120_000,
                "expiresAt": NOW - 1,
                "requestId": format!("approval-{plugin_id}")
            },
            "resource": { "url": "https://cdn.example.com/asset.js", "hop": true },
            "now": NOW
        }),
    );

    assert_denied(&response, "approval_expired");
}

#[test]
fn hop_without_a_bound_approval_resource_is_denied() {
    let plugin_id = unique_plugin_id("hop.no.resource");
    let response = call(
        "authorizeOperation",
        json!({
            "manifest": manifest(&plugin_id, &["api.example.com", "cdn.example.com"]),
            "operation": "network.request",
            "grantedPermissions": ["network.access"],
            "approval": {
                "permission": "network.access",
                "grantedAt": NOW,
                "expiresAt": NOW + 60_000,
                "requestId": format!("approval-{plugin_id}")
            },
            "resource": { "url": "https://cdn.example.com/asset.js", "hop": true },
            "now": NOW
        }),
    );

    assert_denied(&response, "approval_resource_required");
}

#[test]
fn hop_to_a_host_outside_the_manifest_allowlist_is_denied() {
    let response = authorize_with_approval(
        "hop.not.allowlisted",
        &["api.example.com"],
        json!({ "url": "https://cdn.example.com/asset.js", "hop": true }),
        "https://api.example.com/items",
    );

    assert_denied(&response, "host_not_allowlisted");
    assert_eq!(response["result"]["audit"]["hop"], true, "{response}");
}

#[test]
fn hop_to_a_private_resolved_address_is_denied() {
    let response = authorize_with_approval(
        "hop.private.resolved",
        &["api.example.com", "cdn.example.com"],
        json!({
            "url": "https://cdn.example.com/asset.js",
            "hop": true,
            "resolvedAddresses": ["10.0.0.5"]
        }),
        "https://api.example.com/items",
    );

    assert_denied(&response, "resolved_address_not_allowed");
}

#[test]
fn hop_to_a_private_host_is_denied() {
    let response = authorize_with_approval(
        "hop.private.host",
        &["api.example.com", "cdn.example.com"],
        json!({ "url": "https://localhost/asset.js", "hop": true }),
        "https://api.example.com/items",
    );

    assert_denied(&response, "private_host_not_allowed");
}

#[test]
fn hop_field_is_rejected_for_file_operations() {
    let plugin_id = unique_plugin_id("hop.file");
    let response = call(
        "authorizeOperation",
        json!({
            "manifest": {
                "pluginId": plugin_id,
                "version": "1.0.0",
                "permissions": ["files.read"],
                "capabilities": []
            },
            "operation": "file.read",
            "grantedPermissions": ["files.read"],
            "approval": {
                "permission": "files.read",
                "resource": "orbit/a.txt",
                "grantedAt": NOW,
                "expiresAt": NOW + 60_000,
                "requestId": "approval-hop-file"
            },
            "resource": { "path": "orbit/a.txt", "hop": true },
            "now": NOW
        }),
    );

    assert_denied(&response, "unexpected_resource_field");
}

#[test]
fn hop_false_keeps_the_approval_resource_binding() {
    let response = authorize_with_approval(
        "hop.false.mismatch",
        &["api.example.com", "cdn.example.com"],
        json!({ "url": "https://cdn.example.com/asset.js", "hop": false }),
        "https://api.example.com/items",
    );

    assert_denied(&response, "approval_resource_mismatch");
    assert!(
        response["result"]["audit"].get("hop").is_none(),
        "{response}"
    );
}

fn arbitrary_url_text() -> impl Strategy<Value = String> {
    let scheme = prop_oneof![
        Just("https".to_owned()),
        Just("http".to_owned()),
        Just("HTTPS".to_owned()),
        Just("file".to_owned()),
        any::<String>(),
    ];
    let authority = prop_oneof![
        4 => any::<String>(),
        3 => prop::collection::vec(any::<char>(), 0..48)
            .prop_map(|chars| chars.into_iter().collect::<String>()),
        2 => (any::<u8>(), any::<u8>(), any::<u8>(), any::<u8>())
            .prop_map(|(a, b, c, d)| format!("{a}.{b}.{c}.{d}")),
        2 => (any::<u16>(), any::<u16>())
            .prop_map(|(a, b)| format!("[{a:x}::{b:x}]")),
    ];
    let port = prop::option::of(any::<u32>());

    (scheme, authority, port).prop_map(|(scheme, authority, port)| match port {
        Some(port) => format!("{scheme}://{authority}:{port}/path?q=1#f"),
        None => format!("{scheme}://{authority}/path?q=1#f"),
    })
}

proptest! {
    #![proptest_config(ProptestConfig {
        cases: 256,
        failure_persistence: None,
        ..ProptestConfig::default()
    })]

    #[test]
    fn arbitrary_urls_never_panic(url in arbitrary_url_text()) {
        let response = call("validateNetwork", json!({ "url": url }));
        prop_assert!(response.get("ok").is_some());
        prop_assert!(
            response["result"].is_object() || response["error"].is_object(),
            "validateNetwork must answer with a report or a structured error: {response}"
        );
    }
}
