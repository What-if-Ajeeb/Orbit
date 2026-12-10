use criterion::{criterion_group, criterion_main, Criterion};
use orbit_sandbox_core::dispatch_json;
use serde_json::{json, Value};

fn call(method: &str, params: Value) -> String {
    json!({ "id": "bench", "method": method, "params": params }).to_string()
}

/// Measures the real dispatch path (JSON parse -> method -> validators -> JSON
/// reply) for the hot methods, plus one deny path. The path and URL validators
/// are private, so they are exercised through dispatch_json, which is the exact
/// code the service runs.
fn dispatch(c: &mut Criterion) {
    let manifest = json!({
        "pluginId": "orbit.example.reader",
        "version": "1.0.0",
        "permissions": ["ai.invoke", "files.read", "network.access", "sandbox.inspect"],
        "capabilities": ["tools.ai"]
    });

    let cases: Vec<(&str, String)> = vec![
        ("describe", call("describe", json!({}))),
        (
            "validate_manifest",
            call("validateManifest", json!({ "manifest": manifest })),
        ),
        (
            "validate_path_allow",
            call("validatePath", json!({ "path": "sandbox/notes/readme.txt" })),
        ),
        (
            "validate_path_deny",
            call("validatePath", json!({ "path": "../../databases/orbit.db" })),
        ),
        (
            "validate_network_allow",
            call("validateNetwork", json!({ "url": "https://example.com/api" })),
        ),
        (
            "validate_network_deny",
            call("validateNetwork", json!({ "url": "http://127.0.0.1:8080/admin" })),
        ),
        ("unsupported_method", call("execute", json!({}))),
    ];

    for (name, envelope) in cases {
        c.bench_function(name, |b| b.iter(|| dispatch_json(&envelope)));
    }
}

criterion_group!(benches, dispatch);
criterion_main!(benches);
