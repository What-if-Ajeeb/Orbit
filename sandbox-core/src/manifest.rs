use super::*;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::time::Instant;

const PLUGIN_ID_MAX_LEN: usize = 128;
const VERSION_MAX_LEN: usize = 32;
/// Most hosts one plugin may put on its network allowlist.
pub(crate) const NETWORK_ALLOWLIST_MAX_ENTRIES: usize = 32;
/// Longest accepted allowlist entry, matching the hostname limit.
pub(crate) const NETWORK_ALLOWLIST_ENTRY_MAX_BYTES: usize = 253;

/// Every permission a plugin manifest may declare. `sandbox.execute` is
/// intentionally absent: execution is not a capability of this sandbox.
const KNOWN_PERMISSIONS: [&str; 21] = [
    "network.access",
    "storage.read",
    "storage.write",
    "files.read",
    "files.write",
    "notifications.send",
    "camera.access",
    "microphone.access",
    "location.access",
    "contacts.read",
    "calendar.read",
    "calendar.write",
    "clipboard.read",
    "clipboard.write",
    "ai.invoke",
    "ai.context.read",
    "mcp.connect",
    "credentials.request",
    "background.execute",
    "ui.contribute",
    "sandbox.inspect",
];

pub(crate) const FORBIDDEN_FIELDS: [&str; 8] = [
    "program",
    "instructions",
    "execute",
    "handler",
    "code",
    "script",
    "eval",
    "sandbox.execute",
];

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ValidationReport {
    pub ok: bool,
    pub errors: Vec<String>,
    pub policy_version: u32,
    pub audit: AuditRecord,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct ManifestParams {
    pub(crate) manifest: Value,
}

fn required_string<'a>(object: &'a serde_json::Map<String, Value>, key: &str) -> Option<&'a str> {
    object.get(key).and_then(Value::as_str)
}

fn is_valid_plugin_id(id: &str) -> bool {
    if id.is_empty() || id.len() > PLUGIN_ID_MAX_LEN {
        return false;
    }

    let mut previous_separator = true;
    for ch in id.chars() {
        if ch == '.' || ch == '-' {
            if previous_separator {
                return false;
            }
            previous_separator = true;
        } else if ch.is_ascii_lowercase() || ch.is_ascii_digit() {
            previous_separator = false;
        } else {
            return false;
        }
    }

    !previous_separator && id.chars().next().is_some_and(|ch| ch.is_ascii_lowercase())
}

fn is_valid_version(version: &str) -> bool {
    if version.is_empty() || version.len() > VERSION_MAX_LEN {
        return false;
    }

    let parts: Vec<&str> = version.split('.').collect();
    parts.len() == 3
        && parts
            .iter()
            .all(|part| !part.is_empty() && part.chars().all(|ch| ch.is_ascii_digit()))
}

fn is_known_permission(permission: &str) -> bool {
    KNOWN_PERMISSIONS.contains(&permission)
}

/// One `networkAllowlist` entry: a lowercase hostname, optionally prefixed
/// with `*.` for subdomains. Schemes, paths, ports, credentials, wildcards
/// anywhere else and non-hostname characters are rejected.
fn is_valid_network_allowlist_entry(entry: &str) -> bool {
    if entry.is_empty() || entry.len() > NETWORK_ALLOWLIST_ENTRY_MAX_BYTES {
        return false;
    }

    if entry.bytes().any(|byte| byte.is_ascii_uppercase())
        || entry.contains("://")
        || entry.chars().any(|ch| {
            ch.is_whitespace()
                || ch.is_control()
                || matches!(ch, '/' | '?' | '#' | ':' | '@' | '\\')
        })
    {
        return false;
    }

    let host = entry.strip_prefix("*.").unwrap_or(entry);
    !host.is_empty() && !host.contains('*') && is_valid_hostname(host)
}

fn validate_network_allowlist(value: &Value, errors: &mut Vec<String>) {
    let Some(entries) = value.as_array() else {
        errors.push("networkAllowlist must be an array of hostnames.".to_owned());
        return;
    };

    if entries.len() > NETWORK_ALLOWLIST_MAX_ENTRIES {
        errors.push(format!(
            "networkAllowlist has {} entries; the limit is {}.",
            entries.len(),
            NETWORK_ALLOWLIST_MAX_ENTRIES
        ));
    }

    for (index, entry) in entries.iter().enumerate() {
        match entry.as_str() {
            Some(entry) if is_valid_network_allowlist_entry(entry) => {}
            Some(_) => errors.push(format!(
                "networkAllowlist[{index}] must be a lowercase hostname or *.suffix."
            )),
            None => errors.push(format!("networkAllowlist[{index}] must be a string.")),
        }
    }
}

/// Validates the security-relevant subset of a plugin manifest. Unknown fields
/// are ignored because the full plugin manifest has presentation metadata; any
/// execution-shaped field or `sandbox.execute` permission is rejected.
pub fn validate_manifest(manifest: &Value, policy: &Policy) -> ValidationReport {
    let started = Instant::now();
    let mut errors = Vec::new();
    let mut plugin_id = String::new();

    let Some(object) = manifest.as_object() else {
        return validation_report(
            false,
            vec!["Manifest must be a JSON object.".to_owned()],
            "manifest.validate",
            "",
            "invalid_manifest",
            started,
            policy,
        );
    };

    for key in object.keys() {
        if FORBIDDEN_FIELDS.contains(&key.as_str()) {
            errors.push(format!("Manifest field \"{key}\" is not allowed."));
        }
    }

    match required_string(object, "pluginId") {
        Some(id) if is_valid_plugin_id(id) => plugin_id = id.to_owned(),
        Some(_) => errors.push("pluginId must be a lowercase dotted plugin identifier.".to_owned()),
        None => errors.push("Manifest is missing pluginId.".to_owned()),
    }

    match required_string(object, "version") {
        Some(version) if is_valid_version(version) => {}
        Some(_) => errors.push("version must look like 1.2.3.".to_owned()),
        None => errors.push("Manifest is missing version.".to_owned()),
    }

    if let Some(permissions) = object.get("permissions") {
        match permissions.as_array() {
            Some(entries) => {
                for (index, entry) in entries.iter().enumerate() {
                    match entry.as_str() {
                        Some("sandbox.execute") => errors.push(format!(
                            "permissions[{index}] requests sandbox.execute; execution is not supported."
                        )),
                        Some(permission) if is_known_permission(permission) => {}
                        Some(permission) => {
                            errors.push(format!("permissions[{index}] is unknown: {permission}"))
                        }
                        None => errors.push(format!("permissions[{index}] must be a string.")),
                    }
                }
            }
            None => errors.push("permissions must be an array.".to_owned()),
        }
    }

    if let Some(allowlist) = object.get("networkAllowlist") {
        validate_network_allowlist(allowlist, &mut errors);
    }

    if let Some(capabilities) = object.get("capabilities") {
        match capabilities.as_array() {
            Some(entries) => {
                for (index, entry) in entries.iter().enumerate() {
                    match entry.as_str() {
                        Some(capability)
                            if !capability.is_empty()
                                && capability.len() <= 128
                                && capability
                                    .chars()
                                    .all(|ch| ch.is_ascii_lowercase() || ch.is_ascii_digit() || matches!(ch, '.' | '-')) => {}
                        Some(_) => errors
                            .push(format!("capabilities[{index}] is not a valid capability.")),
                        None => errors.push(format!("capabilities[{index}] must be a string.")),
                    }
                }
            }
            None => errors.push("capabilities must be an array.".to_owned()),
        }
    }

    let ok = errors.is_empty();
    let reason_code = if ok { "valid" } else { "invalid_manifest" };
    validation_report(
        ok,
        errors,
        "manifest.validate",
        &plugin_id,
        reason_code,
        started,
        policy,
    )
}

fn validation_report(
    ok: bool,
    errors: Vec<String>,
    operation: &str,
    plugin_id: &str,
    reason_code: &str,
    started: Instant,
    policy: &Policy,
) -> ValidationReport {
    ValidationReport {
        ok,
        errors,
        policy_version: policy.version,
        audit: audit_record(
            plugin_id,
            operation,
            if ok { "allow" } else { "deny" },
            reason_code,
            None,
            None,
            0,
            started,
            policy,
        ),
    }
}
