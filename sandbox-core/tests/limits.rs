//! Public-surface checks for the per-plugin limits: `describe` must report
//! every enforced limit, and ordinary calls must stay unaffected.

use orbit_sandbox_core::{default_policy, dispatch_json};
use serde_json::{json, Value};

fn call(method: &str, params: Value) -> Value {
    let response =
        dispatch_json(&json!({ "id": "limits", "method": method, "params": params }).to_string());
    serde_json::from_str(&response).expect("dispatch returns JSON")
}

#[test]
fn describe_reports_every_enforced_limit() {
    let policy = default_policy();
    let response = call("describe", json!({}));
    let limits = &response["result"]["limits"];

    assert_eq!(limits["callsPerMinute"], policy.calls_per_minute);
    assert_eq!(limits["bytesPerDay"], policy.bytes_per_day);
    assert_eq!(
        limits["circuitFailureThreshold"],
        policy.circuit_failure_threshold
    );
    assert_eq!(limits["circuitCooldownMs"], policy.circuit_cooldown_ms);

    // The pre-existing limits are still reported alongside the new ones.
    assert_eq!(limits["maxEnvelopeBytes"], policy.max_envelope_bytes);
    assert_eq!(limits["maxFileBytes"], policy.max_file_bytes);
}

#[test]
fn a_valid_plugin_under_the_default_limits_is_unaffected() {
    let manifest = json!({
        "pluginId": "orbit.example.limits.integration",
        "version": "1.0.0",
        "permissions": ["files.read"],
        "capabilities": ["tools.read"]
    });

    for _ in 0..3 {
        let response = call("validateManifest", json!({ "manifest": manifest }));
        assert_eq!(response["result"]["ok"], true, "{response}");
        assert_eq!(response["result"]["audit"]["decision"], "allow");
        assert_eq!(
            response["result"]["audit"]["pluginId"],
            "orbit.example.limits.integration"
        );
    }
}
