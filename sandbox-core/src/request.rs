use super::*;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::borrow::Cow;
use std::time::Instant;

const ALLOWED_METHODS: [&str; 7] = [
    "describe",
    "validateManifest",
    "checkPermission",
    "validatePath",
    "validateNetwork",
    "validateRequest",
    "authorizeOperation",
];

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct RequestParams {
    method: String,
    envelope_bytes: usize,
    #[serde(default)]
    fields: Option<Value>,
    #[serde(default)]
    plugin_id: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct RequestReport {
    ok: bool,
    errors: Vec<Cow<'static, str>>,
    policy_version: u32,
    audit: AuditRecord,
}

pub(crate) fn validate_request_report(params: &RequestParams, policy: &Policy) -> RequestReport {
    let started = Instant::now();
    let mut errors: Vec<Cow<'static, str>> = Vec::new();

    if !ALLOWED_METHODS.contains(&params.method.as_str()) {
        errors.push(format!("Unsupported sandbox method: {}", params.method).into());
    }

    if params.envelope_bytes > policy.max_envelope_bytes {
        errors.push(
            format!(
                "Envelope is {} bytes; limit is {}.",
                params.envelope_bytes, policy.max_envelope_bytes
            )
            .into(),
        );
    }

    if let Some(fields) = &params.fields {
        match fields.as_object() {
            Some(object) => {
                if object.len() > policy.max_request_fields {
                    errors.push(
                        format!(
                            "Request has {} fields; limit is {}.",
                            object.len(),
                            policy.max_request_fields
                        )
                        .into(),
                    );
                }

                for key in object.keys() {
                    if FORBIDDEN_FIELDS.contains(&key.as_str()) {
                        errors.push(format!("Request field \"{key}\" is not allowed.").into());
                    }
                }

                scan_forbidden_values(fields, 0, &mut errors);
            }
            None => errors.push("fields must be a JSON object.".into()),
        }
    }

    let ok = errors.is_empty();

    RequestReport {
        ok,
        errors,
        policy_version: policy.version,
        audit: audit_record(
            params.plugin_id.as_deref().unwrap_or(""),
            "request.validate",
            if ok { "allow" } else { "deny" },
            if ok { "valid_request" } else { "invalid_request" },
            None,
            Some(&params.method),
            0,
            started,
            policy,
        ),
    }
}

fn scan_forbidden_values(value: &Value, depth: usize, errors: &mut Vec<Cow<'static, str>>) {
    if depth > 8 {
        errors.push("Request fields are nested too deeply.".into());
        return;
    }

    match value {
        Value::Object(object) => {
            for (key, entry) in object {
                if FORBIDDEN_FIELDS.contains(&key.as_str()) {
                    errors.push(format!("Request field \"{key}\" is not allowed.").into());
                }
                scan_forbidden_values(entry, depth + 1, errors);
            }
        }
        Value::Array(entries) => {
            for entry in entries {
                scan_forbidden_values(entry, depth + 1, errors);
            }
        }
        Value::String(text) if text == "sandbox.execute" => {
            errors.push("sandbox.execute is not a supported permission.".into());
        }
        _ => {}
    }
}
