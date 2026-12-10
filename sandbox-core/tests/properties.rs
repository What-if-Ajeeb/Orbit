//! Property-based tests for the sandbox dispatch surface.
//!
//! Every property drives the real `dispatch_json` entry point (the one the
//! Kotlin bridge and the JNI layer call) rather than a private helper, so a
//! panic, a non-JSON reply or a policy escape is caught exactly where it would
//! happen in production. Cases stay at proptest's fast default of 256.

use orbit_sandbox_core::dispatch_json;
use proptest::prelude::*;
use serde_json::{json, Value};

fn config() -> ProptestConfig {
    ProptestConfig {
        cases: 256,
        // A failing case is printed, never persisted into the crate.
        failure_persistence: None,
        ..ProptestConfig::default()
    }
}

/// One full call envelope, exactly as the bridge builds it, dispatched and
/// parsed back. A malformed envelope would fail here rather than in a test.
fn dispatch(method: &str, params: Value) -> Value {
    let envelope = json!({ "id": "property", "method": method, "params": params }).to_string();
    serde_json::from_str(&dispatch_json(&envelope))
        .expect("dispatch_json must always answer with a JSON document")
}

/// Text shapes the fuzz budget cares about: arbitrary Unicode, NUL bytes,
/// percent escapes next to multi-byte characters, traversal-looking paths and
/// strings longer than every configured limit.
fn arbitrary_text() -> impl Strategy<Value = String> {
    prop_oneof![
        5 => any::<String>(),
        3 => prop::collection::vec(any::<char>(), 0..64)
            .prop_map(|chars| chars.into_iter().collect()),
        2 => prop::collection::vec(any::<char>(), 0..2048)
            .prop_map(|chars| chars.into_iter().collect()),
        1 => Just("\0".to_owned()),
        1 => Just("nul\0inside".to_owned()),
        1 => Just("../".repeat(300)),
        1 => Just("orbit/../../databases/orbit.db".to_owned()),
        1 => Just("orbit/%2e%2e/database".to_owned()),
        1 => Just("%é".to_owned()),
        1 => Just("percent%aé".to_owned()),
        1 => Just("é%41/%C3%A9/\u{4e16}\u{754c}".to_owned()),
        1 => Just("a".repeat(9_000)),
        1 => Just("é".repeat(2_000)),
        // Accepted shapes, so the invariants below run on real normalizations
        // and not only on rejected input.
        1 => Just("orbit/notes/today.txt".to_owned()),
        1 => Just("./orbit//notes/./today.txt".to_owned()),
        1 => Just("notes/%41.txt".to_owned()),
        1 => Just("é/文件/notes.txt".to_owned()),
        1 => Just("https://example.com/path?q=1#fragment".to_owned()),
        1 => Just("HTTPS://Example.COM:443/a".to_owned()),
        1 => Just("https://sub.example.com:8443/x".to_owned()),
    ]
}

/// Arbitrary text, including multi-byte characters next to `%`.
fn path_text() -> impl Strategy<Value = String> {
    arbitrary_text()
}

fn arbitrary_key() -> impl Strategy<Value = String> {
    prop_oneof![
        3 => any::<String>(),
        1 => Just("program".to_owned()),
        1 => Just("sandbox.execute".to_owned()),
        1 => Just("permissions".to_owned()),
        1 => Just("pluginId".to_owned()),
    ]
}

/// A bounded recursive JSON document. Strings stay short so a manifest
/// envelope never trips the 64 KiB envelope limit and always reaches
/// `validate_manifest`.
fn arbitrary_json() -> impl Strategy<Value = Value> {
    let leaf = prop_oneof![
        2 => Just(Value::Null),
        1 => any::<bool>().prop_map(Value::Bool),
        2 => any::<i64>().prop_map(Value::from),
        3 => any::<String>().prop_map(Value::String),
    ];

    leaf.prop_recursive(4, 32, 8, |inner| {
        prop_oneof![
            2 => prop::collection::vec(inner.clone(), 0..4).prop_map(Value::Array),
            1 => prop::collection::hash_map(arbitrary_key(), inner, 0..4)
                .prop_map(|object| Value::Object(object.into_iter().collect())),
        ]
    })
}

/// The host part of a normalized `https://host[:port]/...` URL, with the
/// brackets and port removed. Only used to assert the host is non-empty.
fn host_of(url: &str) -> &str {
    let rest = url.strip_prefix("https://").unwrap_or_default();
    let authority = rest.split(['/', '?', '#']).next().unwrap_or_default();
    if let Some(after_bracket) = authority.strip_prefix('[') {
        after_bracket.split(']').next().unwrap_or_default()
    } else {
        authority.split(':').next().unwrap_or_default()
    }
}

proptest! {
    #![proptest_config(config())]

    #[test]
    fn dispatch_json_never_panics_on_arbitrary_text(raw in arbitrary_text()) {
        let response = dispatch_json(&raw);
        let parsed: Value = serde_json::from_str(&response)
            .expect("dispatch_json must answer with JSON");
        prop_assert!(parsed.get("id").is_some_and(Value::is_string));
        prop_assert!(parsed.get("ok").is_some_and(Value::is_boolean));
    }

    #[test]
    fn accepted_paths_stay_relative_normalized_and_traversal_free(path in path_text()) {
        let response = dispatch("validatePath", json!({ "path": path }));
        prop_assert_eq!(response["id"].as_str(), Some("property"));
        prop_assert_eq!(response["ok"].as_bool(), Some(true));
        let report = &response["result"];
        prop_assert!(report.is_object(), "validatePath must return a report: {report}");
        if report["ok"] == Value::Bool(true) {
            let normalized = report["normalizedPath"]
                .as_str()
                .expect("an accepted path has a normalized form");
            prop_assert!(!normalized.starts_with('/'), "absolute path escaped: {normalized}");
            prop_assert!(!normalized.contains('\\'), "backslash escaped: {normalized}");
            prop_assert!(
                normalized.split('/').all(|segment| segment != ".."),
                "traversal segment escaped: {normalized}"
            );
        }
    }

    #[test]
    fn accepted_urls_are_https_with_a_non_empty_host(url in arbitrary_text()) {
        let response = dispatch("validateNetwork", json!({ "url": url }));
        prop_assert_eq!(response["id"].as_str(), Some("property"));
        prop_assert_eq!(response["ok"].as_bool(), Some(true));
        let report = &response["result"];
        prop_assert!(report.is_object(), "validateNetwork must return a report: {report}");
        if report["ok"] == Value::Bool(true) {
            let normalized = report["normalizedUrl"]
                .as_str()
                .expect("an accepted URL has a normalized form");
            prop_assert!(
                normalized.starts_with("https://"),
                "non-https scheme escaped: {normalized}"
            );
            prop_assert!(!host_of(normalized).is_empty(), "empty host escaped: {normalized}");
        }
    }

    #[test]
    fn manifest_validation_always_returns_a_report(manifest in arbitrary_json()) {
        let response = dispatch("validateManifest", json!({ "manifest": manifest }));
        prop_assert_eq!(response["id"].as_str(), Some("property"));
        prop_assert_eq!(response["ok"].as_bool(), Some(true));
        let report = &response["result"];
        prop_assert!(report.is_object(), "validateManifest must return a report: {report}");
        prop_assert!(report["ok"].is_boolean());
        prop_assert!(report["errors"].is_array());
        prop_assert!(report["policyVersion"].is_u64());
        prop_assert!(report["audit"].is_object());
        prop_assert!(report["audit"]["decision"].is_string());
    }
}

/// Regression: `%` followed by a multi-byte character (`%aé`) must be a
/// structured `invalid_encoding` denial, never a panic.
#[test]
fn multibyte_after_percent_escape_is_rejected_not_panicking() {
    let response = dispatch("validatePath", json!({ "path": "%aé" }));
    assert_eq!(response["result"]["ok"], false);
    assert_eq!(response["result"]["audit"]["decision"], "deny");
}
