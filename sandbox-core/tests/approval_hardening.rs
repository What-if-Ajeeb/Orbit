use orbit_sandbox_core::dispatch_json;
use serde_json::{json, Value};

const NOW: u64 = 1_700_000_000_000;

fn call(method: &str, params: Value) -> Value {
    let response =
        dispatch_json(&json!({ "id": "test", "method": method, "params": params }).to_string());
    serde_json::from_str(&response).expect("dispatch returns JSON")
}

fn manifest() -> Value {
    json!({
        "pluginId": "orbit.example.reader",
        "version": "1.0.0",
        "permissions": ["files.read", "network.access"],
        "capabilities": []
    })
}

fn approval(resource: &str, granted_at: u64, expires_at: u64, request_id: &str) -> Value {
    json!({
        "permission": "files.read",
        "resource": resource,
        "grantedAt": granted_at,
        "expiresAt": expires_at,
        "requestId": request_id
    })
}

fn authorize_with(approval: Value, path: &str, now: u64) -> Value {
    call(
        "authorizeOperation",
        json!({
            "manifest": manifest(),
            "operation": "file.read",
            "grantedPermissions": ["files.read"],
            "approval": approval,
            "resource": { "path": path },
            "now": now
        }),
    )
}

fn authorize(path: &str, request_id: &str, now: u64) -> Value {
    authorize_with(
        approval(path, now - 1_000, now + 60_000, request_id),
        path,
        now,
    )
}

fn assert_denied_with(response: &Value, expected_code: &str) {
    assert_eq!(
        response["ok"], true,
        "approval should reach policy evaluation, not fail as params: {response}"
    );
    assert_eq!(response["result"]["decision"], "deny", "{response}");
    assert_eq!(
        response["result"]["reasonCode"], expected_code,
        "{response}"
    );
    assert_eq!(
        response["result"]["audit"]["decision"], "deny",
        "{response}"
    );
}

fn assert_malformed(response: &Value) {
    assert_eq!(response["ok"], false, "{response}");
    assert_eq!(response["error"]["code"], "invalid_params", "{response}");
}

#[test]
fn valid_approval_is_still_allowed() {
    let response = authorize("orbit/hardening/valid.txt", "hardening-valid", NOW);

    assert_eq!(response["ok"], true, "{response}");
    assert_eq!(response["result"]["decision"], "allow", "{response}");
    assert_eq!(response["result"]["reasonCode"], "allowed");
    assert_eq!(
        response["result"]["normalizedResource"],
        "orbit/hardening/valid.txt"
    );
    assert_eq!(response["result"]["approvalRequestId"], "hardening-valid");
}

#[test]
fn expired_approval_is_denied() {
    // `expiresAt == now` must be denied: expiry has to be strictly in the future.
    for expires_at in [NOW, NOW - 1] {
        let response = authorize_with(
            approval(
                "orbit/hardening/expired.txt",
                NOW - 120_000,
                expires_at,
                "hardening-expired",
            ),
            "orbit/hardening/expired.txt",
            NOW,
        );
        assert_denied_with(&response, "approval_expired");
    }
}

#[test]
fn future_granted_at_is_denied_beyond_clock_skew() {
    let granted_at = NOW + 60_001;
    let response = authorize_with(
        approval(
            "orbit/hardening/future.txt",
            granted_at,
            granted_at + 30_000,
            "hardening-future",
        ),
        "orbit/hardening/future.txt",
        NOW,
    );

    assert_denied_with(&response, "approval_not_yet_valid");
}

#[test]
fn zero_and_absurd_timestamps_are_denied() {
    let cases = [
        // Zero grant time.
        (0, NOW + 60_000),
        // Zero expiry.
        (NOW - 1_000, 0),
        // Absurd grant time.
        (u64::MAX, u64::MAX),
        // Absurd expiry.
        (NOW - 1_000, u64::MAX),
    ];

    for (granted_at, expires_at) in cases {
        let response = authorize_with(
            approval(
                "orbit/hardening/absurd.txt",
                granted_at,
                expires_at,
                "hardening-absurd",
            ),
            "orbit/hardening/absurd.txt",
            NOW,
        );
        assert_denied_with(&response, "approval_invalid");
    }
}

#[test]
fn approval_lifetime_beyond_policy_ttl_is_denied() {
    let response = authorize_with(
        approval(
            "orbit/hardening/ttl.txt",
            NOW - 10_000,
            NOW + 400_000,
            "hardening-ttl",
        ),
        "orbit/hardening/ttl.txt",
        NOW,
    );

    assert_denied_with(&response, "approval_ttl_exceeded");
}

#[test]
fn approval_bound_to_another_resource_is_denied() {
    let response = authorize_with(
        approval(
            "orbit/hardening/approved.txt",
            NOW - 1_000,
            NOW + 60_000,
            "hardening-resource",
        ),
        "orbit/hardening/requested.txt",
        NOW,
    );

    assert_denied_with(&response, "approval_resource_mismatch");
}

#[test]
fn approval_replayed_with_another_request_id_is_denied() {
    let path = "orbit/hardening/replay.txt";
    let first = authorize(path, "hardening-replay-original", NOW);
    assert_eq!(first["result"]["decision"], "allow", "{first}");

    let replayed = authorize(path, "hardening-replay-swapped", NOW);
    assert_denied_with(&replayed, "approval_request_replay");
}

#[test]
fn empty_or_oversized_request_ids_are_denied() {
    for request_id in ["", "   ", &"r".repeat(121)] {
        let response = authorize("orbit/hardening/request-id.txt", request_id, NOW);
        assert_denied_with(&response, "approval_request_invalid");
    }
}

#[test]
fn malformed_approval_types_are_denied() {
    let path = "orbit/hardening/malformed.txt";
    let base = json!({
        "permission": "files.read",
        "resource": path,
        "grantedAt": NOW - 1_000,
        "expiresAt": NOW + 60_000,
        "requestId": "hardening-malformed"
    });

    let mut cases: Vec<Value> = Vec::new();

    // Wrong scalar types.
    for (field, value) in [
        ("grantedAt", json!("not-a-number")),
        ("expiresAt", json!(-1)),
        ("grantedAt", json!(1.5)),
        ("permission", json!(42)),
        ("requestId", json!(["nested"])),
    ] {
        let mut approval = base.clone();
        approval[field] = value;
        cases.push(approval);
    }

    // Wrong resource shape.
    let mut approval = base.clone();
    approval["resource"] = json!({ "path": path });
    cases.push(approval);

    // Unknown fields are rejected by `deny_unknown_fields`.
    let mut approval = base.clone();
    approval["token"] = json!("secret");
    cases.push(approval);

    for approval in cases {
        let response = authorize_with(approval, path, NOW);
        assert_malformed(&response);
    }
}
