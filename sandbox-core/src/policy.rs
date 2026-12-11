use super::*;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::HashMap;
use std::sync::{Mutex, OnceLock};
use std::time::Instant;

const APPROVAL_CLOCK_SKEW_MS: u64 = 60_000;
const APPROVAL_REQUEST_ID_MAX_LEN: usize = 120;
/// Upper bound for approval timestamps (9999-12-31T23:59:59.999Z). Values
/// beyond this are treated as malformed rather than as a far-future grant.
const APPROVAL_TIMESTAMP_MAX_MS: u64 = 253_402_300_799_999;

/// Compares two strings without exiting on the first differing byte.
///
/// Approval identity fields (request ids, bound resources) are compared this
/// way so a caller cannot learn a matching prefix from response timing. Length
/// is not treated as secret: unequal lengths return `false` immediately, while
/// equal-length inputs always scan every byte.
fn constant_time_eq(left: &str, right: &str) -> bool {
    let left = left.as_bytes();
    let right = right.as_bytes();

    if left.len() != right.len() {
        return false;
    }

    let mut difference = 0u8;
    for (left_byte, right_byte) in left.iter().zip(right) {
        difference |= left_byte ^ right_byte;
    }

    difference == 0
}

const SECURITY_CAPABILITIES: [&str; 7] = [
    "manifest-validation",
    "permission-enforcement",
    "approval-enforcement",
    "path-validation",
    "network-policy-validation",
    "request-validation",
    "audit-events",
];

const ALLOWED_OPERATIONS: [&str; 7] = [
    "file.read",
    "file.stat",
    "file.list",
    "file.search",
    "file.write",
    "file.delete",
    "network.request",
];

const SANDBOX_PERMISSIONS: [&str; 4] = [
    "files.read",
    "files.write",
    "network.access",
    "sandbox.inspect",
];

/// Binds one approval nonce to the exact approval envelope it first
/// authorized. A replay that only swaps the nonce is denied; a genuinely fresh
/// approval with a new issue time gets a different binding.
struct ApprovalBinding {
    request_id: String,
    expires_at: u64,
}

static APPROVAL_BINDINGS: OnceLock<Mutex<HashMap<String, ApprovalBinding>>> = OnceLock::new();

fn default_max_file_list_depth() -> u32 {
    DEFAULT_MAX_FILE_LIST_DEPTH
}

fn default_max_file_search_results() -> u32 {
    DEFAULT_MAX_FILE_SEARCH_RESULTS
}

fn default_max_file_search_query_chars() -> usize {
    DEFAULT_MAX_FILE_SEARCH_QUERY_CHARS
}

fn default_max_network_redirects() -> u32 {
    DEFAULT_MAX_NETWORK_REDIRECTS
}

fn default_max_network_response_bytes() -> usize {
    DEFAULT_MAX_NETWORK_RESPONSE_BYTES
}

fn default_network_timeout_ms() -> u64 {
    DEFAULT_NETWORK_TIMEOUT_MS
}

fn default_allowed_network_content_types() -> Vec<String> {
    DEFAULT_ALLOWED_NETWORK_CONTENT_TYPES
        .iter()
        .map(|content_type| (*content_type).to_owned())
        .collect()
}

pub fn default_policy() -> Policy {
    Policy {
        version: POLICY_VERSION,
        allowed_operations: ALLOWED_OPERATIONS.iter().map(|op| (*op).to_owned()).collect(),
        allowed_network_schemes: vec!["https".to_owned()],
        allowed_network_hosts: vec!["*".to_owned()],
        max_envelope_bytes: MAX_ENVELOPE_BYTES,
        max_file_bytes: 256 * 1024,
        max_path_bytes: 1_024,
        max_file_list_depth: DEFAULT_MAX_FILE_LIST_DEPTH,
        max_file_search_results: DEFAULT_MAX_FILE_SEARCH_RESULTS,
        max_file_search_query_chars: DEFAULT_MAX_FILE_SEARCH_QUERY_CHARS,
        max_network_url_bytes: 2_048,
        max_network_redirects: DEFAULT_MAX_NETWORK_REDIRECTS,
        max_network_response_bytes: DEFAULT_MAX_NETWORK_RESPONSE_BYTES,
        network_timeout_ms: DEFAULT_NETWORK_TIMEOUT_MS,
        allowed_network_content_types: default_allowed_network_content_types(),
        max_request_fields: 32,
        approval_ttl_seconds: 300,
        calls_per_minute: 120,
        bytes_per_day: 5 * 1024 * 1024,
        circuit_failure_threshold: 5,
        circuit_cooldown_ms: 60_000,
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Policy {
    pub version: u32,
    pub allowed_operations: Vec<String>,
    pub allowed_network_schemes: Vec<String>,
    pub allowed_network_hosts: Vec<String>,
    pub max_envelope_bytes: usize,
    pub max_file_bytes: usize,
    pub max_path_bytes: usize,
    /// Deepest directory walk a `file.list` may request.
    #[serde(default = "default_max_file_list_depth")]
    pub max_file_list_depth: u32,
    /// Most entries a `file.search` may request.
    #[serde(default = "default_max_file_search_results")]
    pub max_file_search_results: u32,
    /// Longest `file.search` query, in Unicode scalar values.
    #[serde(default = "default_max_file_search_query_chars")]
    pub max_file_search_query_chars: usize,
    pub max_network_url_bytes: usize,
    /// Most redirects one mediated fetch may follow.
    #[serde(default = "default_max_network_redirects")]
    pub max_network_redirects: u32,
    /// Largest response body a mediated fetch may read.
    #[serde(default = "default_max_network_response_bytes")]
    pub max_network_response_bytes: usize,
    /// Wall-clock budget for one mediated fetch.
    #[serde(default = "default_network_timeout_ms")]
    pub network_timeout_ms: u64,
    /// Content types a mediated fetch may return.
    #[serde(default = "default_allowed_network_content_types")]
    pub allowed_network_content_types: Vec<String>,
    pub max_request_fields: usize,
    pub approval_ttl_seconds: u64,
    /// Admitted sandbox calls per plugin inside one 60 s sliding window.
    pub calls_per_minute: u32,
    /// Bytes one plugin may consume per UTC day.
    pub bytes_per_day: u64,
    /// Consecutive denials that open the per-plugin circuit.
    pub circuit_failure_threshold: u32,
    /// How long an open circuit keeps denying calls.
    pub circuit_cooldown_ms: u64,
}

/// Approval evidence supplied by the host for one operation.
///
/// One-time use cannot be enforced here. This core keeps no durable grant
/// state between calls, so the same envelope (same request id included) can be
/// evaluated repeatedly; the in-process binding done by
/// [`bind_approval_request_id`] only stops a replay that swaps the request id,
/// and it is lost when the process restarts. The host's grant store owns
/// consuming an approval exactly once, and the `requestId` is the identity it
/// should consume.
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct ApprovalEvidence {
    permission: String,
    granted_at: u64,
    expires_at: u64,
    /// The exact resource this grant covers. Rust normalizes it with the same
    /// path/URL rules as the operation before comparing, so a grant cannot be
    /// replayed against another file or endpoint.
    #[serde(default)]
    resource: Option<String>,
    #[serde(default)]
    request_id: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct PermissionParams {
    manifest: Value,
    #[serde(default)]
    granted_permissions: Vec<String>,
    requested_permission: String,
    #[serde(default)]
    approval: Option<ApprovalEvidence>,
    #[serde(default)]
    now: Option<u64>,
}

#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct ResourceRequest {
    #[serde(default)]
    pub(crate) path: Option<String>,
    #[serde(default)]
    pub(crate) url: Option<String>,
    /// UTF-8 payload of a `file.write`.
    #[serde(default)]
    pub(crate) content: Option<String>,
    /// SHA-256 of `content`, computed by the trusted host.
    #[serde(default)]
    pub(crate) content_hash: Option<String>,
    /// Text of a `file.search`.
    #[serde(default)]
    pub(crate) query: Option<String>,
    /// Requested result cap of a `file.search`.
    #[serde(default)]
    pub(crate) max_results: Option<u32>,
    /// Requested walk depth of a `file.list`.
    #[serde(default)]
    pub(crate) max_depth: Option<u32>,
    /// HTTP method of a `network.request`; GET when omitted.
    #[serde(default)]
    pub(crate) method: Option<String>,
    /// SHA-256 of the request body, computed by the trusted host. Required
    /// for methods other than GET/HEAD.
    #[serde(default)]
    pub(crate) body_hash: Option<String>,
    /// Addresses the URL hostname resolved to, as literal IPv4 or IPv6
    /// strings. Only `network.request` accepts this field. Each address is
    /// checked against the same blocked ranges as a URL host, so a DNS answer
    /// cannot rebind an allowlisted name onto a private address. At most 16
    /// entries; an empty array means the name has not resolved yet and skips
    /// the check just like an absent field.
    #[serde(default)]
    pub(crate) resolved_addresses: Option<Vec<String>>,
    /// True when this authorization covers a redirect hop of an
    /// already-approved `network.request`. A hop still requires the same
    /// declared/granted permission, a valid unexpired approval with a
    /// well-formed bound resource, the manifest network allowlist, the SSRF
    /// host blocklist and resolved-address validation; only the exact
    /// equality between the approval resource and the hop URL is skipped.
    /// Only `network.request` accepts this field.
    #[serde(default)]
    pub(crate) hop: Option<bool>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct AuthorizeParams {
    manifest: Value,
    operation: String,
    #[serde(default)]
    granted_permissions: Vec<String>,
    #[serde(default)]
    approval: Option<ApprovalEvidence>,
    #[serde(default)]
    resource: ResourceRequest,
    #[serde(default)]
    now: Option<u64>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct PermissionDecision {
    allowed: bool,
    permission: String,
    declared: bool,
    granted: bool,
    approval_required: bool,
    reason: String,
    reason_code: String,
    policy_version: u32,
    audit: AuditRecord,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct Limits {
    max_envelope_bytes: usize,
    max_file_bytes: usize,
    max_path_bytes: usize,
    max_file_list_depth: u32,
    max_file_search_results: u32,
    max_file_search_query_chars: usize,
    max_network_url_bytes: usize,
    max_network_redirects: u32,
    max_network_response_bytes: usize,
    network_timeout_ms: u64,
    allowed_network_content_types: Vec<String>,
    max_network_allowlist_entries: usize,
    max_request_fields: usize,
    approval_ttl_seconds: u64,
    calls_per_minute: u32,
    bytes_per_day: u64,
    circuit_failure_threshold: u32,
    circuit_cooldown_ms: u64,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct OperationDecision {
    decision: String,
    operation: String,
    permission: Option<String>,
    normalized_resource: Option<String>,
    reason: String,
    reason_code: String,
    policy_version: u32,
    approval_request_id: Option<String>,
    limits: Limits,
    audit: AuditRecord,
}

pub(crate) fn describe(policy: &Policy) -> Result<Value, (&'static str, String)> {
    Ok(json!({
        "coreVersion": CORE_VERSION,
        "policyVersion": policy.version,
        "isolation": "android-isolated-process",
        "securityCapabilities": SECURITY_CAPABILITIES,
        "allowedOperations": policy.allowed_operations,
        "permissions": SANDBOX_PERMISSIONS,
        "execution": false,
        "limits": limits(policy),
    }))
}

fn is_sensitive_permission(permission: &str) -> bool {
    matches!(permission, "files.read" | "files.write" | "network.access")
}

fn evaluate_approval(
    permission: &str,
    approval: Option<&ApprovalEvidence>,
    policy: &Policy,
    now: u64,
) -> Result<(), (&'static str, String)> {
    let Some(approval) = approval else {
        return Err((
            "approval_required",
            format!("A fresh user approval is required for {permission}."),
        ));
    };

    if approval.permission != permission {
        return Err((
            "approval_permission_mismatch",
            "Approval evidence does not cover the requested permission.".to_owned(),
        ));
    }

    // Zero, negative (rejected by `u64` deserialization) and absurd timestamps
    // are malformed approvals, not merely stale ones. Saturating arithmetic
    // below must never be handed values that make it meaningless.
    if approval.granted_at == 0
        || approval.expires_at == 0
        || approval.granted_at > APPROVAL_TIMESTAMP_MAX_MS
        || approval.expires_at > APPROVAL_TIMESTAMP_MAX_MS
    {
        return Err((
            "approval_invalid",
            "Approval timestamps are missing or out of range.".to_owned(),
        ));
    }

    if approval.granted_at > now.saturating_add(APPROVAL_CLOCK_SKEW_MS) {
        return Err((
            "approval_not_yet_valid",
            "Approval was granted in the future.".to_owned(),
        ));
    }

    // `expires_at` must be strictly greater than `now`: an approval that
    // expires exactly at the current instant is already expired.
    if approval.expires_at <= now {
        return Err((
            "approval_expired",
            "Approval has expired; ask the user again.".to_owned(),
        ));
    }

    if approval.expires_at <= approval.granted_at {
        return Err((
            "approval_invalid",
            "Approval expiry must be after it was granted.".to_owned(),
        ));
    }

    if let Some(request_id) = approval.request_id.as_deref() {
        if request_id.trim().is_empty() || request_id.len() > APPROVAL_REQUEST_ID_MAX_LEN {
            return Err((
                "approval_request_invalid",
                "Approval request id is missing or invalid.".to_owned(),
            ));
        }
    }

    let ttl_ms = policy.approval_ttl_seconds.saturating_mul(1_000);

    if approval.expires_at.saturating_sub(approval.granted_at) > ttl_ms {
        return Err((
            "approval_ttl_exceeded",
            format!(
                "Approval lifetime exceeds the {} second policy limit.",
                policy.approval_ttl_seconds
            ),
        ));
    }

    Ok(())
}

/// Requires and binds a non-empty approval nonce for operation authorization.
///
/// This is a replay *binding*, not one-time consumption: the nonce is pinned to
/// the envelope for the lifetime of this process so a grant cannot be replayed
/// under a different request id. Reusing the same envelope and request id is
/// indistinguishable from a legitimate retry here, so the host's grant store
/// must consume the request id exactly once.
fn bind_approval_request_id(
    approval: &ApprovalEvidence,
    plugin_id: &str,
    operation: &str,
    resource: &str,
    now: u64,
) -> Result<String, (&'static str, String)> {
    let request_id = approval
        .request_id
        .as_deref()
        .map(str::trim)
        .filter(|id| !id.is_empty() && id.len() <= APPROVAL_REQUEST_ID_MAX_LEN)
        .ok_or_else(|| {
            (
                "approval_request_required",
                "Approval evidence must include a request id.".to_owned(),
            )
        })?;

    // Include the issue window so a fresh approval for the same resource can
    // replace an expired one, while mutating only the nonce on an existing
    // approval stays denied.
    let key = format!(
        "{}|{}|{}|{}|{}|{}",
        plugin_id,
        operation,
        approval.permission,
        resource,
        approval.granted_at,
        approval.expires_at
    );
    let bindings = APPROVAL_BINDINGS.get_or_init(|| Mutex::new(HashMap::new()));
    let mut bindings = bindings.lock().unwrap_or_else(|poisoned| poisoned.into_inner());

    if let Some(existing) = bindings.get(&key) {
        if existing.expires_at > now && !constant_time_eq(&existing.request_id, request_id) {
            return Err((
                "approval_request_replay",
                "Approval request id does not match the bound authorization.".to_owned(),
            ));
        }
    }

    bindings.insert(
        key,
        ApprovalBinding {
            request_id: request_id.to_owned(),
            expires_at: approval.expires_at,
        },
    );
    Ok(request_id.to_owned())
}

/// Checks that approval evidence is bound to the exact resource Rust authorized.
/// This runs after operation-specific normalization so `./a//b` cannot be used
/// to replay a grant for `a/b`, and a URL grant cannot be reused on another host.
///
/// `require_match` is false only for an explicit redirect hop: the grant was
/// issued for the first URL of the chain, so exact equality is skipped, but the
/// grant must still be present and normalize to a well-formed resource.
fn evaluate_approval_resource(
    approval: Option<&ApprovalEvidence>,
    operation: &str,
    expected_resource: &str,
    policy: &Policy,
    require_match: bool,
) -> Result<(), (&'static str, String)> {
    let Some(approval) = approval else {
        return Err((
            "approval_required",
            "A fresh user approval is required for this resource.".to_owned(),
        ));
    };

    let Some(bound_resource) = approval.resource.as_deref() else {
        return Err((
            "approval_resource_required",
            "Approval evidence must be bound to one resource.".to_owned(),
        ));
    };

    let normalized_bound = match operation {
        "file.read" | "file.stat" | "file.list" | "file.search" | "file.write" | "file.delete" => {
            normalize_file_approval_resource(operation, bound_resource, policy)
        }
        "network.request" => {
            normalize_network_approval_resource(bound_resource, expected_resource, policy)
        }
        _ => {
            return Err((
                "unsupported_operation",
                format!("Unsupported sandbox operation: {operation}"),
            ))
        }
    }
    .map_err(|_| {
        (
            "approval_resource_invalid",
            "Approval evidence is bound to an invalid resource.".to_owned(),
        )
    })?;

    // Exact byte equality on the normalized forms, compared without an early
    // exit so the binding cannot be probed byte by byte through timing.
    if require_match && !constant_time_eq(&normalized_bound, expected_resource) {
        return Err((
            "approval_resource_mismatch",
            "Approval evidence is bound to a different resource.".to_owned(),
        ));
    }

    Ok(())
}

pub(crate) fn check_permission(params: &PermissionParams, policy: &Policy) -> PermissionDecision {
    let started = Instant::now();
    let now = params.now.unwrap_or_else(now_ms);
    let permission = params.requested_permission.as_str();
    let audit = |decision: &str,
                 reason_code: &str,
                 plugin_id: &str,
                 declared: bool,
                 granted: bool,
                 approval_required: bool| {
        let _ = declared;
        let _ = granted;
        let _ = approval_required;
        audit_record(
            plugin_id,
            "permission.check",
            decision,
            reason_code,
            Some(permission),
            None,
            0,
            started,
            policy,
        )
    };

    let validation = validate_manifest(&params.manifest, policy);
    let plugin_id = params
        .manifest
        .get("pluginId")
        .and_then(Value::as_str)
        .unwrap_or("");

    if !validation.ok {
        return PermissionDecision {
            allowed: false,
            permission: permission.to_owned(),
            declared: false,
            granted: false,
            approval_required: is_sensitive_permission(permission),
            reason: validation.errors.join(" "),
            reason_code: "invalid_manifest".to_owned(),
            policy_version: policy.version,
            audit: audit("deny", "invalid_manifest", plugin_id, false, false, false),
        };
    }

    if !SANDBOX_PERMISSIONS.contains(&permission) {
        return PermissionDecision {
            allowed: false,
            permission: permission.to_owned(),
            declared: false,
            granted: false,
            approval_required: false,
            reason: format!("Unknown sandbox permission: {permission}"),
            reason_code: "unknown_permission".to_owned(),
            policy_version: policy.version,
            audit: audit("deny", "unknown_permission", plugin_id, false, false, false),
        };
    }

    let declared = params
        .manifest
        .get("permissions")
        .and_then(Value::as_array)
        .is_some_and(|entries| entries.iter().any(|entry| entry.as_str() == Some(permission)));
    let granted = params
        .granted_permissions
        .iter()
        .any(|entry| entry == permission);
    let approval_required = is_sensitive_permission(permission);

    if !declared {
        return PermissionDecision {
            allowed: false,
            permission: permission.to_owned(),
            declared,
            granted,
            approval_required,
            reason: format!("The manifest does not declare {permission}."),
            reason_code: "permission_not_declared".to_owned(),
            policy_version: policy.version,
            audit: audit("deny", "permission_not_declared", plugin_id, declared, granted, approval_required),
        };
    }

    if !granted {
        return PermissionDecision {
            allowed: false,
            permission: permission.to_owned(),
            declared,
            granted,
            approval_required,
            reason: format!("The user has not granted {permission}."),
            reason_code: "permission_not_granted".to_owned(),
            policy_version: policy.version,
            audit: audit("deny", "permission_not_granted", plugin_id, declared, granted, approval_required),
        };
    }

    if approval_required {
        if let Err((code, message)) =
            evaluate_approval(permission, params.approval.as_ref(), policy, now)
        {
            return PermissionDecision {
                allowed: false,
                permission: permission.to_owned(),
                declared,
                granted,
                approval_required,
                reason: message,
                reason_code: code.to_owned(),
                policy_version: policy.version,
                audit: audit("deny", code, plugin_id, declared, granted, approval_required),
            };
        }
    }

    PermissionDecision {
        allowed: true,
        permission: permission.to_owned(),
        declared,
        granted,
        approval_required,
        reason: format!("{permission} is declared, granted and approved."),
        reason_code: "allowed".to_owned(),
        policy_version: policy.version,
        audit: audit("allow", "allowed", plugin_id, declared, granted, approval_required),
    }
}

fn permission_for_operation(operation: &str) -> Option<&'static str> {
    match operation {
        "file.read" | "file.stat" | "file.list" | "file.search" => Some("files.read"),
        "file.write" | "file.delete" => Some("files.write"),
        "network.request" => Some("network.access"),
        _ => None,
    }
}

pub(crate) fn authorize_operation(params: &AuthorizeParams, policy: &Policy) -> OperationDecision {
    let started = Instant::now();
    let now = params.now.unwrap_or_else(now_ms);
    let plugin_id = params
        .manifest
        .get("pluginId")
        .and_then(Value::as_str)
        .unwrap_or("");
    let permission = permission_for_operation(&params.operation);
    let resource = params
        .resource
        .path
        .as_deref()
        .or(params.resource.url.as_deref());
    // An explicit redirect hop only exists for `network.request`; every other
    // operation rejects the field in its plan, so it never reads as a hop.
    let hop = params.operation == "network.request" && params.resource.hop == Some(true);

    let deny = |reason_code: &str, reason: String| {
        let mut audit = audit_record(
            plugin_id,
            &params.operation,
            "deny",
            reason_code,
            permission,
            resource,
            0,
            started,
            policy,
        );
        if hop {
            audit.hop = Some(true);
        }
        OperationDecision {
            decision: "deny".to_owned(),
            operation: params.operation.clone(),
            permission: permission.map(str::to_owned),
            normalized_resource: None,
            reason,
            reason_code: reason_code.to_owned(),
            policy_version: policy.version,
            approval_request_id: None,
            limits: limits(policy),
            audit,
        }
    };

    let Some(permission) = permission else {
        return deny(
            "unsupported_operation",
            format!("Unsupported sandbox operation: {}", params.operation),
        );
    };

    if !policy
        .allowed_operations
        .iter()
        .any(|allowed| allowed == &params.operation)
    {
        return deny(
            "operation_not_allowed",
            format!("Operation is not enabled by policy: {}", params.operation),
        );
    }

    let validation = validate_manifest(&params.manifest, policy);

    if !validation.ok {
        return deny("invalid_manifest", validation.errors.join(" "));
    }

    let permission_params = PermissionParams {
        manifest: params.manifest.clone(),
        granted_permissions: params.granted_permissions.clone(),
        requested_permission: permission.to_owned(),
        approval: params.approval.clone(),
        now: Some(now),
    };
    let permission_decision = check_permission(&permission_params, policy);

    if !permission_decision.allowed {
        return deny(
            &permission_decision.reason_code,
            permission_decision.reason,
        );
    }

    // `approval_resource` is what the grant must cover: the normalized path for
    // read-only operations, `<path>#<contentHash>` for a write, the URL for
    // network access. `content_bytes` is the UTF-8 payload a write would store.
    let (normalized_resource, approval_resource, content_bytes) = match params.operation.as_str() {
        "file.read" | "file.stat" | "file.list" | "file.search" | "file.write" | "file.delete" => {
            let Some(path) = params.resource.path.as_deref() else {
                return deny(
                    "missing_resource",
                    "A file operation requires a path.".to_owned(),
                );
            };

            let normalized = match validate_path_value(path, policy) {
                Ok(normalized) => normalized,
                Err((code, message)) => return deny(code, message),
            };

            match plan_file_operation(&params.operation, &params.resource, &normalized, policy) {
                Ok(plan) => (normalized, plan.approval_resource, plan.content_bytes),
                Err((code, message)) => return deny(code, message),
            }
        }
        "network.request" => {
            match plan_network_operation(&params.resource, &params.manifest, policy) {
                Ok(plan) => (plan.normalized_url, plan.approval_resource, 0),
                Err((code, message)) => return deny(code, message),
            }
        }
        _ => {
            return deny(
                "unsupported_operation",
                format!("Unsupported sandbox operation: {}", params.operation),
            )
        }
    };

    if let Err((code, message)) = evaluate_approval_resource(
        params.approval.as_ref(),
        &params.operation,
        &approval_resource,
        policy,
        !hop,
    ) {
        return deny(code, message);
    }

    // The request nonce is part of the approval envelope, not public metadata.
    // A grant must not be replayed under a different user-visible request id.
    let approval_request_id = match bind_approval_request_id(
        params.approval.as_ref().expect("approval was evaluated"),
        plugin_id,
        &params.operation,
        &approval_resource,
        now,
    ) {
        Ok(request_id) => request_id,
        Err((code, message)) => {
            let mut denied = deny(code, message);
            denied.approval_request_id = params
                .approval
                .as_ref()
                .and_then(|approval| approval.request_id.clone());
            denied.audit.request_id = denied.approval_request_id.clone();
            return denied;
        }
    };

    let mut audit = audit_record(
        plugin_id,
        &params.operation,
        "allow",
        "allowed",
        Some(permission),
        Some(&approval_resource),
        content_bytes,
        started,
        policy,
    );
    audit.request_id = Some(approval_request_id.clone());
    if hop {
        audit.hop = Some(true);
    }

    OperationDecision {
        decision: "allow".to_owned(),
        operation: params.operation.clone(),
        permission: Some(permission.to_owned()),
        normalized_resource: Some(normalized_resource.clone()),
        reason: format!(
            "{permission} is declared, granted and approved for request {approval_request_id}."
        ),
        reason_code: "allowed".to_owned(),
        policy_version: policy.version,
        approval_request_id: Some(approval_request_id),
        limits: limits(policy),
        audit,
    }
}

fn limits(policy: &Policy) -> Limits {
    Limits {
        max_envelope_bytes: policy.max_envelope_bytes,
        max_file_bytes: policy.max_file_bytes,
        max_path_bytes: policy.max_path_bytes,
        max_file_list_depth: policy.max_file_list_depth,
        max_file_search_results: policy.max_file_search_results,
        max_file_search_query_chars: policy.max_file_search_query_chars,
        max_network_url_bytes: policy.max_network_url_bytes,
        max_network_redirects: policy.max_network_redirects,
        max_network_response_bytes: policy.max_network_response_bytes,
        network_timeout_ms: policy.network_timeout_ms,
        allowed_network_content_types: policy.allowed_network_content_types.clone(),
        max_network_allowlist_entries: NETWORK_ALLOWLIST_MAX_ENTRIES,
        max_request_fields: policy.max_request_fields,
        approval_ttl_seconds: policy.approval_ttl_seconds,
        calls_per_minute: policy.calls_per_minute,
        bytes_per_day: policy.bytes_per_day,
        circuit_failure_threshold: policy.circuit_failure_threshold,
        circuit_cooldown_ms: policy.circuit_cooldown_ms,
    }
}
