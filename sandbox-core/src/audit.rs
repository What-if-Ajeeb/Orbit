use super::*;
use serde::Serialize;
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{Instant, SystemTime, UNIX_EPOCH};

static AUDIT_SEQUENCE: AtomicU64 = AtomicU64::new(0);

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AuditRecord {
    pub id: String,
    pub at: u64,
    pub plugin_id: String,
    pub operation: String,
    pub decision: String,
    pub reason_code: String,
    pub permission: Option<String>,
    pub resource_hash: Option<String>,
    pub bytes: usize,
    pub duration_ms: u64,
    pub policy_version: u32,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub request_id: Option<String>,
    /// Set only when a `network.request` authorized one redirect hop, so a
    /// chain can be reconstructed hop by hop from the audit events.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub hop: Option<bool>,
}

pub(crate) fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_millis() as u64)
        .unwrap_or(0)
}

// Audit fields are all distinct dimensions of one record; a struct would only
// add indirection at the hot path.
#[allow(clippy::too_many_arguments)]
pub(crate) fn audit_record(
    plugin_id: &str,
    operation: &str,
    decision: &str,
    reason_code: &str,
    permission: Option<&str>,
    resource: Option<&str>,
    bytes: usize,
    started: Instant,
    policy: &Policy,
) -> AuditRecord {
    let sequence = AUDIT_SEQUENCE.fetch_add(1, Ordering::Relaxed);
    let at = now_ms();
    AuditRecord {
        id: format!("audit-{at}-{sequence}"),
        at,
        plugin_id: plugin_id.to_owned(),
        operation: operation.to_owned(),
        decision: decision.to_owned(),
        reason_code: reason_code.to_owned(),
        permission: permission.map(str::to_owned),
        resource_hash: resource.map(fnv1a64),
        bytes,
        duration_ms: started.elapsed().as_millis() as u64,
        policy_version: policy.version,
        request_id: None,
        hop: None,
    }
}

fn fnv1a64(value: &str) -> String {
    let mut hash = 0xcbf2_9ce4_8422_2325u64;

    for byte in value.as_bytes() {
        hash ^= u64::from(*byte);
        hash = hash.wrapping_mul(0x0000_0100_0000_01b3);
    }

    format!("{hash:016x}")
}
