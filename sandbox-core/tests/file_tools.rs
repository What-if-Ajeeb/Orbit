//! Policy-layer tests for the mediated file operations: `file.write`,
//! `file.list`, `file.stat` and `file.search`.
//!
//! Every case drives the real `dispatch_json` entry point, exactly like the
//! Kotlin bridge does. Each test uses its own plugin id so the process-wide
//! rate limiter and circuit breaker cannot leak between tests.

use orbit_sandbox_core::{default_policy, dispatch_json};
use proptest::prelude::*;
use serde_json::{json, Value};

const NOW: u64 = 1_700_000_000_000;
/// SHA-256 of "hello". The core does not hash content itself; it only binds the
/// host-computed digest.
const HASH: &str = "2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824";
/// SHA-256 of "world".
const OTHER_HASH: &str = "486ea46224d1bb4fb680f34f7c9ad96a8f24ec88be73ea8e5a6c65260e9cb8a7";

fn call(method: &str, params: Value) -> Value {
    let response = dispatch_json(
        &json!({ "id": "file-tools", "method": method, "params": params }).to_string(),
    );
    serde_json::from_str(&response).expect("dispatch returns JSON")
}

fn manifest(plugin_id: &str) -> Value {
    json!({
        "pluginId": plugin_id,
        "version": "1.0.0",
        "permissions": ["files.read", "files.write"],
        "capabilities": []
    })
}

fn approval(permission: &str, resource: &str, request_id: &str) -> Value {
    json!({
        "permission": permission,
        "resource": resource,
        "grantedAt": NOW,
        "expiresAt": NOW + 60_000,
        "requestId": request_id
    })
}

#[allow(clippy::too_many_arguments)]
fn authorize(
    plugin_id: &str,
    operation: &str,
    resource: Value,
    permission: &str,
    approval_resource: &str,
    request_id: &str,
) -> Value {
    call(
        "authorizeOperation",
        json!({
            "manifest": manifest(plugin_id),
            "operation": operation,
            "grantedPermissions": [permission],
            "approval": approval(permission, approval_resource, request_id),
            "resource": resource,
            "now": NOW
        }),
    )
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
fn write_with_matching_approval_is_allowed() {
    let response = authorize(
        "orbit.example.files.write.allow",
        "file.write",
        json!({
            "path": "./orbit//notes/./today.txt",
            "content": "hello",
            "contentHash": HASH
        }),
        "files.write",
        // The approval side is normalized with the same rules.
        &format!("./orbit//notes/./today.txt#{HASH}"),
        "write-allow-1",
    );

    assert_allowed(&response, "orbit/notes/today.txt");
    assert_eq!(
        response["result"]["permission"], "files.write",
        "{response}"
    );
    assert_eq!(
        response["result"]["approvalRequestId"], "write-allow-1",
        "{response}"
    );
}

#[test]
fn write_without_content_is_denied() {
    let response = authorize(
        "orbit.example.files.write.no-content",
        "file.write",
        json!({ "path": "orbit/notes/no-content.txt", "contentHash": HASH }),
        "files.write",
        &format!("orbit/notes/no-content.txt#{HASH}"),
        "write-no-content",
    );

    assert_denied(&response, "file_content_required");
}

#[test]
fn write_without_content_hash_is_denied() {
    let response = authorize(
        "orbit.example.files.write.no-hash",
        "file.write",
        json!({ "path": "orbit/notes/no-hash.txt", "content": "hello" }),
        "files.write",
        "orbit/notes/no-hash.txt",
        "write-no-hash",
    );

    assert_denied(&response, "file_content_hash_required");
}

#[test]
fn write_with_mismatched_content_hash_is_denied() {
    let response = authorize(
        "orbit.example.files.write.mismatch",
        "file.write",
        json!({
            "path": "orbit/notes/mismatch.txt",
            "content": "hello",
            "contentHash": HASH
        }),
        "files.write",
        &format!("orbit/notes/mismatch.txt#{OTHER_HASH}"),
        "write-mismatch",
    );

    assert_denied(&response, "approval_resource_mismatch");
}

#[test]
fn write_with_approval_bound_to_the_path_only_is_denied() {
    let response = authorize(
        "orbit.example.files.write.path-only",
        "file.write",
        json!({
            "path": "orbit/notes/path-only.txt",
            "content": "hello",
            "contentHash": HASH
        }),
        "files.write",
        "orbit/notes/path-only.txt",
        "write-path-only",
    );

    assert_denied(&response, "approval_resource_invalid");
}

#[test]
fn write_with_a_malformed_content_hash_is_denied() {
    for (index, hash) in [HASH.to_uppercase(), "abc".to_owned(), "g".repeat(64)]
        .into_iter()
        .enumerate()
    {
        let response = authorize(
            "orbit.example.files.write.bad-hash",
            "file.write",
            json!({
                "path": format!("orbit/notes/bad-hash-{index}.txt"),
                "content": "hello",
                "contentHash": hash
            }),
            "files.write",
            &format!("orbit/notes/bad-hash-{index}.txt#{HASH}"),
            &format!("write-bad-hash-{index}"),
        );

        assert_denied(&response, "file_content_hash_invalid");
    }
}

#[test]
fn write_with_a_traversal_path_is_denied() {
    let response = authorize(
        "orbit.example.files.write.traversal",
        "file.write",
        json!({
            "path": "../secret.txt",
            "content": "hello",
            "contentHash": HASH
        }),
        "files.write",
        &format!("orbit/notes/ok.txt#{HASH}"),
        "write-traversal",
    );

    assert_denied(&response, "path_traversal");
}

#[test]
fn write_rejects_read_only_fields() {
    let response = authorize(
        "orbit.example.files.write.extra",
        "file.write",
        json!({
            "path": "orbit/notes/extra.txt",
            "content": "hello",
            "contentHash": HASH,
            "query": "todo"
        }),
        "files.write",
        &format!("orbit/notes/extra.txt#{HASH}"),
        "write-extra",
    );

    assert_denied(&response, "unexpected_resource_field");
}

#[test]
fn list_accepts_a_valid_path_and_bounded_depth() {
    let response = authorize(
        "orbit.example.files.list.allow",
        "file.list",
        json!({ "path": "./orbit//notes/", "maxDepth": 2 }),
        "files.read",
        "orbit/notes",
        "list-allow",
    );

    assert_allowed(&response, "orbit/notes");
}

#[test]
fn list_rejects_an_unbounded_depth() {
    for (index, depth) in [0u32, default_policy().max_file_list_depth + 1]
        .into_iter()
        .enumerate()
    {
        let response = authorize(
            "orbit.example.files.list.depth",
            "file.list",
            json!({ "path": "orbit/notes", "maxDepth": depth }),
            "files.read",
            "orbit/notes",
            &format!("list-depth-{index}"),
        );

        assert_denied(&response, "file_max_depth_invalid");
    }
}

#[test]
fn stat_accepts_a_valid_path() {
    let response = authorize(
        "orbit.example.files.stat.allow",
        "file.stat",
        json!({ "path": "./orbit//notes/today.txt" }),
        "files.read",
        "orbit/notes/today.txt",
        "stat-allow",
    );

    assert_allowed(&response, "orbit/notes/today.txt");
}

#[test]
fn stat_rejects_a_write_payload() {
    let response = authorize(
        "orbit.example.files.stat.payload",
        "file.stat",
        json!({ "path": "orbit/notes/today.txt", "content": "hello" }),
        "files.read",
        "orbit/notes/today.txt",
        "stat-payload",
    );

    assert_denied(&response, "unexpected_resource_field");
}

#[test]
fn search_accepts_a_valid_path_query_and_result_cap() {
    let response = authorize(
        "orbit.example.files.search.allow",
        "file.search",
        json!({ "path": "./orbit//notes", "query": "todo", "maxResults": 5 }),
        "files.read",
        "orbit/notes",
        "search-allow",
    );

    assert_allowed(&response, "orbit/notes");
}

#[test]
fn search_requires_a_query() {
    let response = authorize(
        "orbit.example.files.search.no-query",
        "file.search",
        json!({ "path": "orbit/notes" }),
        "files.read",
        "orbit/notes",
        "search-no-query",
    );

    assert_denied(&response, "file_query_required");
}

#[test]
fn search_rejects_an_empty_query() {
    let response = authorize(
        "orbit.example.files.search.empty-query",
        "file.search",
        json!({ "path": "orbit/notes", "query": "" }),
        "files.read",
        "orbit/notes",
        "search-empty-query",
    );

    assert_denied(&response, "file_query_invalid");
}

#[test]
fn search_rejects_an_oversized_query() {
    let response = authorize(
        "orbit.example.files.search.long-query",
        "file.search",
        json!({
            "path": "orbit/notes",
            "query": "x".repeat(default_policy().max_file_search_query_chars + 1)
        }),
        "files.read",
        "orbit/notes",
        "search-long-query",
    );

    assert_denied(&response, "file_query_too_long");
}

#[test]
fn search_rejects_an_unbounded_result_cap() {
    for (index, max_results) in [0u32, default_policy().max_file_search_results + 1]
        .into_iter()
        .enumerate()
    {
        let response = authorize(
            "orbit.example.files.search.results",
            "file.search",
            json!({ "path": "orbit/notes", "query": "todo", "maxResults": max_results }),
            "files.read",
            "orbit/notes",
            &format!("search-results-{index}"),
        );

        assert_denied(&response, "file_max_results_invalid");
    }
}

#[test]
fn malformed_resource_types_are_rejected_without_panicking() {
    let cases = [
        json!({ "path": "orbit/a.txt", "content": 42, "contentHash": HASH }),
        json!({ "path": "orbit/a.txt", "contentHash": ["not-a-string"] }),
        json!({ "path": "orbit/a.txt", "query": { "text": "x" } }),
        json!({ "path": "orbit/a.txt", "maxResults": "many" }),
        json!({ "path": "orbit/a.txt", "maxDepth": -1 }),
    ];

    for resource in cases {
        let response = authorize(
            "orbit.example.files.malformed",
            "file.write",
            resource,
            "files.write",
            "orbit/a.txt",
            "malformed-resource",
        );

        assert_eq!(response["ok"], false, "{response}");
        assert_eq!(response["error"]["code"], "invalid_params", "{response}");
    }
}

#[test]
fn describe_reports_the_file_limits_and_operations() {
    let policy = default_policy();
    let response = call("describe", json!({}));
    let limits = &response["result"]["limits"];

    assert_eq!(limits["maxFileListDepth"], policy.max_file_list_depth);
    assert_eq!(
        limits["maxFileSearchResults"],
        policy.max_file_search_results
    );
    assert_eq!(
        limits["maxFileSearchQueryChars"],
        policy.max_file_search_query_chars
    );

    let operations = response["result"]["allowedOperations"]
        .as_array()
        .expect("describe reports the operation allowlist");
    for operation in ["file.write", "file.list", "file.stat", "file.search"] {
        assert!(
            operations.contains(&json!(operation)),
            "{operation} missing"
        );
    }
}

fn arbitrary_json() -> impl Strategy<Value = Value> {
    let leaf = prop_oneof![
        2 => Just(Value::Null),
        1 => any::<bool>().prop_map(Value::Bool),
        2 => any::<i64>().prop_map(Value::from),
        3 => any::<String>().prop_map(Value::String),
    ];

    leaf.prop_recursive(3, 24, 6, |inner| {
        prop_oneof![
            2 => prop::collection::vec(inner.clone(), 0..3).prop_map(Value::Array),
            1 => prop::collection::hash_map(any::<String>(), inner, 0..3)
                .prop_map(|object| Value::Object(object.into_iter().collect())),
        ]
    })
}

proptest! {
    #![proptest_config(ProptestConfig {
        cases: 256,
        failure_persistence: None,
        ..ProptestConfig::default()
    })]

    #[test]
    fn arbitrary_authorize_params_never_panic(params in arbitrary_json()) {
        let response = call("authorizeOperation", params);
        prop_assert_eq!(response["id"].as_str(), Some("file-tools"));
        prop_assert!(response["ok"].is_boolean());
    }
}
