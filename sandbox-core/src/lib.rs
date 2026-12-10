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
mod manifest;
mod network;
mod path;
mod policy;
mod request;

pub(crate) use audit::*;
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
use std::sync::OnceLock;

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
fn dispatch_call(
    method: &str,
    params: Value,
    policy: &Policy,
) -> Result<Value, (&'static str, String)> {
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
}

/// Exposed to Kotlin through JNI. Returns a JSON response for every request,
/// including malformed requests, so native errors never cross the FFI boundary.
pub fn dispatch_json(raw: &str) -> String {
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

    match dispatch_call(&method, params, cached_policy()) {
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
