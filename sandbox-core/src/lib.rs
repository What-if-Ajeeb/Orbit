//! Security-sensitive core for the ORBIT Android mobile sandbox.
//!
//! This crate is deliberately data-only. Android code sends JSON requests over
//! a Binder/Messenger boundary; this crate validates manifests, evaluates
//! policy, checks permissions and approvals, validates paths, URLs and request
//! envelopes, and returns a structured audit record for every decision.
//!
//! It never reads files, opens sockets, loads JavaScript or native code, or
//! executes guest instructions. The app-process Kotlin boundary performs any
//! bounded platform operation only after this core returns `allow`.

mod audit;
mod ffi;
mod file;
mod limits;
mod manifest;
mod network;
mod path;
mod policy;
mod request;

pub(crate) use audit::*;
pub(crate) use file::*;
pub(crate) use limits::*;
pub(crate) use manifest::*;
pub(crate) use network::*;
pub(crate) use path::*;
pub(crate) use policy::*;
pub(crate) use request::*;

pub use audit::AuditRecord;
pub use manifest::{validate_manifest, ValidationReport};
pub use policy::{default_policy, Policy};

use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::borrow::Cow;
use std::sync::{Mutex, OnceLock};
use std::time::Instant;

pub const CORE_VERSION: &str = "0.2.0";
pub const POLICY_VERSION: u32 = 3;
pub const MAX_ENVELOPE_BYTES: usize = 64 * 1024;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct ErrorInfo<'a> {
    code: Cow<'a, str>,
    message: Cow<'a, str>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct Response<'a> {
    id: Cow<'a, str>,
    ok: bool,
    result: Option<Value>,
    error: Option<ErrorInfo<'a>>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Call {
    id: String,
    method: String,
    params: Value,
}

fn cached_policy() -> &'static Policy {
    static POLICY: OnceLock<Policy> = OnceLock::new();
    POLICY.get_or_init(default_policy)
}

/// Routes one parsed call. `params` is consumed so each branch can deserialize
/// its own parameter struct without cloning the JSON value first.
///
/// Methods that carry a plugin identity are charged against the process-local
/// limiter before the policy work runs, and their outcome feeds the circuit
/// breaker afterwards. The limiter lock is only ever held for the counter
/// update itself, never across JSON parsing or serialization.
fn dispatch_call(
    method: &str,
    params: Value,
    policy: &Policy,
    limiter: &Mutex<Limiter>,
) -> Result<Value, (&'static str, String)> {
    let started = Instant::now();
    let now = now_ms();
    let plugin_id = plugin_id_from_params(&params).map(str::to_owned);

    if let Some(plugin_id) = plugin_id.as_deref() {
        let denial = {
            let mut limiter = lock_limiter(limiter);
            limiter.check(plugin_id, now, 0).err()
        };

        if let Some(denial) = denial {
            {
                let mut limiter = lock_limiter(limiter);
                limiter.record_outcome(plugin_id, now, true);
            }
            return Ok(limit_denial(method, plugin_id, &denial, 0, started, policy));
        }
    }

    // The closure keeps `?` inside the method match: every error path still
    // reaches the outcome accounting below instead of skipping it.
    let result = (|| -> Result<Value, (&'static str, String)> {
        match method {
            "describe" => describe(policy),
            "validateManifest" => {
                let params: ManifestParams = serde_json::from_value(params)
                    .map_err(|error| ("invalid_params", error.to_string()))?;
                let report = validate_manifest(&params.manifest, policy);
                serde_json::to_value(report)
                    .map_err(|error| ("serialization_failed", error.to_string()))
            }
            "checkPermission" => {
                let params: PermissionParams = serde_json::from_value(params)
                    .map_err(|error| ("invalid_params", error.to_string()))?;
                serde_json::to_value(check_permission(&params, policy))
                    .map_err(|error| ("serialization_failed", error.to_string()))
            }
            "validatePath" => {
                let params: PathParams = serde_json::from_value(params)
                    .map_err(|error| ("invalid_params", error.to_string()))?;
                serde_json::to_value(validate_path_report(&params, policy))
                    .map_err(|error| ("serialization_failed", error.to_string()))
            }
            "validateNetwork" => {
                let params: NetworkParams = serde_json::from_value(params)
                    .map_err(|error| ("invalid_params", error.to_string()))?;
                serde_json::to_value(validate_network_report(&params, policy))
                    .map_err(|error| ("serialization_failed", error.to_string()))
            }
            "validateRequest" => {
                let params: RequestParams = serde_json::from_value(params)
                    .map_err(|error| ("invalid_params", error.to_string()))?;
                serde_json::to_value(validate_request_report(&params, policy))
                    .map_err(|error| ("serialization_failed", error.to_string()))
            }
            "authorizeOperation" => {
                let params: AuthorizeParams = serde_json::from_value(params)
                    .map_err(|error| ("invalid_params", error.to_string()))?;
                serde_json::to_value(authorize_operation(&params, policy))
                    .map_err(|error| ("serialization_failed", error.to_string()))
            }
            _ => Err((
                "unsupported_method",
                format!("Unsupported sandbox method: {method}"),
            )),
        }
    })();

    if let Some(plugin_id) = plugin_id.as_deref() {
        // Only limit violations feed the circuit breaker. Policy denials
        // (expired approval, invalid manifest) and malformed params are the
        // sandbox working correctly, and counting them would let any caller
        // lock a plugin out with five bad requests. An allow is the success
        // that closes the circuit.
        let succeeded = matches!(&result, Ok(value) if !result_is_denied(value));

        // A read result reports its content length as `bytesRead` (or as the
        // `content` string); charge it against the daily quota after the fact
        // because the length only exists once the read returned.
        let bytes = result.as_ref().map(result_bytes).unwrap_or(0);

        let quota_denial = {
            let mut limiter = lock_limiter(limiter);
            let denial = if bytes > 0 {
                limiter.charge_bytes(plugin_id, now, bytes).err()
            } else {
                None
            };
            let denied = denial.is_some();
            if denied || succeeded {
                limiter.record_outcome(plugin_id, now, denied);
            }
            denial
        };

        if let Some(denial) = quota_denial {
            return Ok(limit_denial(
                method, plugin_id, &denial, bytes, started, policy,
            ));
        }
    }

    result
}

/// Plugin identity carried by a call: top-level `pluginId` or the manifest's.
/// Ids the manifest validator would reject (empty or oversized) are left to it.
fn plugin_id_from_params(params: &Value) -> Option<&str> {
    let object = params.as_object()?;
    object
        .get("pluginId")
        .and_then(Value::as_str)
        .or_else(|| object.get("manifest")?.get("pluginId")?.as_str())
}

/// A method result counts as a denial when its shape says so; `ok` covers
/// validation reports, `allowed` covers permission decisions and `decision`
/// covers operation decisions.
fn result_is_denied(result: &Value) -> bool {
    result.get("decision").and_then(Value::as_str) == Some("deny")
        || result.get("allowed").and_then(Value::as_bool) == Some(false)
        || result.get("ok").and_then(Value::as_bool) == Some(false)
}

/// Content length reported by a result, if any.
fn result_bytes(result: &Value) -> u64 {
    if let Some(bytes) = result.get("bytesRead").and_then(Value::as_u64) {
        return bytes;
    }

    result
        .get("content")
        .and_then(Value::as_str)
        .map(|content| content.len() as u64)
        .unwrap_or(0)
}

/// Structured limit denial. It keeps both report-style (`ok`) and
/// decision-style (`decision`, `allowed`) keys so every existing consumer
/// reads a deny instead of a malformed result, and it always carries an audit
/// record.
fn limit_denial(
    method: &str,
    plugin_id: &str,
    denial: &LimitDenial,
    bytes: u64,
    started: Instant,
    policy: &Policy,
) -> Value {
    let reason_code = denial.reason_code();
    let audit = audit_record(
        plugin_id,
        method,
        "deny",
        reason_code,
        None,
        None,
        usize::try_from(bytes).unwrap_or(usize::MAX),
        started,
        policy,
    );

    serde_json::json!({
        "ok": false,
        "allowed": false,
        "decision": "deny",
        "operation": method,
        "reason": denial.message(),
        "reasonCode": reason_code,
        "errors": [format!("{reason_code}: {}", denial.message())],
        "policyVersion": policy.version,
        "audit": audit,
    })
}

/// Exposed to Kotlin through JNI. Returns a JSON response for every request,
/// including malformed requests, so native errors never cross the FFI boundary.
pub fn dispatch_json(raw: &str) -> String {
    let policy = cached_policy();
    dispatch_json_with(raw, policy, global_limiter(policy))
}

/// Dispatch against an explicit policy and limiter.
///
/// Production always uses [`dispatch_json`]; tests inject a tiny policy and a
/// fresh limiter so fake time and counters never leak into global state.
fn dispatch_json_with(raw: &str, policy: &Policy, limiter: &Mutex<Limiter>) -> String {
    if raw.len() > MAX_ENVELOPE_BYTES {
        return error_response(
            "",
            "envelope_too_large",
            "Sandbox request exceeds the maximum envelope size.",
        );
    }

    let call: Call = match serde_json::from_str(raw) {
        Ok(call) => call,
        Err(error) => {
            return error_response("", "invalid_envelope", format!("Invalid sandbox call: {error}"));
        }
    };

    let Call { id, method, params } = call;

    match dispatch_call(&method, params, policy, limiter) {
        Ok(value) => serde_json::to_string(&Response {
            id: Cow::Borrowed(&id),
            ok: true,
            result: Some(value),
            error: None,
        })
        .unwrap_or_else(|_| {
            error_response(
                &id,
                "serialization_failed",
                "Unable to serialize sandbox response.",
            )
        }),
        Err((code, message)) => error_response(&id, code, message),
    }
}

pub(crate) fn error_response<'a>(
    id: &'a str,
    code: &'a str,
    message: impl Into<Cow<'a, str>>,
) -> String {
    serde_json::to_string(&Response {
        id: Cow::Borrowed(id),
        ok: false,
        result: None,
        error: Some(ErrorInfo {
            code: Cow::Borrowed(code),
            message: message.into(),
        }),
    })
    .unwrap_or_else(|_| {
        r#"{"id":"","ok":false,"result":null,"error":{"code":"serialization_failed","message":"Unable to serialize sandbox error."}}"#
            .to_owned()
    })
}
