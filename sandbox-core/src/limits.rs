//! Per-plugin call rate limits, daily byte quotas and a circuit breaker.
//!
//! Everything here is pure computation: no clock, no I/O, no persistence. Each
//! entry point takes `now_ms` from the caller, so dispatch uses the process
//! wall clock while tests inject fake time and stay deterministic.
//!
//! State is process-local and intentionally lost when the isolated sandbox
//! process restarts. This crate does not invent durable quota storage; the host
//! owns any accounting that must survive a restart.
//!
//! Plugin ids are asserted by the caller, so this is a resource guard against
//! runaway or abusive plugins, not an authentication or identity check.

use super::*;
use std::collections::{HashMap, VecDeque};

/// Width of the sliding call window.
pub(crate) const RATE_WINDOW_MS: u64 = 60_000;
/// Width of the quota window: one UTC calendar day.
pub(crate) const QUOTA_WINDOW_MS: u64 = 86_400_000;
/// Plugin ids longer than the manifest limit are not tracked: the manifest
/// validator rejects them before any real work happens, and using them as map
/// keys would let a hostile envelope grow the limiter state.
const MAX_PLUGIN_ID_BYTES: usize = 128;
/// Hard ceiling for the sliding window even if a policy asks for more, so one
/// plugin can never grow an unbounded timestamp queue.
const MAX_CALLS_PER_WINDOW: usize = 10_000;
/// Bound for tracked plugin state; the least recently seen entry is evicted.
const MAX_TRACKED_PLUGINS: usize = 256;

/// Stable reason codes carried by every limit denial.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum LimitReasonCode {
    RateLimited,
    QuotaExceeded,
    CircuitOpen,
}

impl LimitReasonCode {
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::RateLimited => "rate_limited",
            Self::QuotaExceeded => "quota_exceeded",
            Self::CircuitOpen => "circuit_open",
        }
    }
}

/// One structured limit denial: a stable reason code plus a short message.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct LimitDenial {
    reason_code: LimitReasonCode,
    message: String,
}

impl LimitDenial {
    fn new(reason_code: LimitReasonCode, message: impl Into<String>) -> Self {
        Self {
            reason_code,
            message: message.into(),
        }
    }

    /// Stable wire value: `rate_limited`, `quota_exceeded` or `circuit_open`.
    pub fn reason_code(&self) -> &'static str {
        self.reason_code.as_str()
    }

    pub fn message(&self) -> &str {
        &self.message
    }
}

/// The policy numbers the limiter enforces, copied once when it is built.
#[derive(Debug, Clone, Copy)]
struct LimitConfig {
    calls_per_minute: usize,
    bytes_per_day: u64,
    circuit_failure_threshold: u32,
    circuit_cooldown_ms: u64,
}

impl LimitConfig {
    /// Reads the enforced limits from policy. Zero budgets fail closed: a zero
    /// call budget denies every call and a zero byte budget denies any
    /// positive charge. The call budget is capped so the window stays bounded.
    fn from_policy(policy: &Policy) -> Self {
        Self {
            calls_per_minute: (policy.calls_per_minute as usize).min(MAX_CALLS_PER_WINDOW),
            bytes_per_day: policy.bytes_per_day,
            circuit_failure_threshold: policy.circuit_failure_threshold.max(1),
            circuit_cooldown_ms: policy.circuit_cooldown_ms,
        }
    }
}

/// Per-plugin limiter state. All fields are best-effort and process-local.
#[derive(Debug, Default)]
struct PluginState {
    /// Admitted call timestamps inside the current window, oldest first. Only
    /// admitted calls are queued, so a denied retry cannot keep a plugin
    /// locked out by refilling its own window.
    calls: VecDeque<u64>,
    /// UTC day key (`now_ms / QUOTA_WINDOW_MS`) the byte counter belongs to.
    day_key: Option<u64>,
    bytes_used: u64,
    consecutive_denials: u32,
    circuit_open_until_ms: Option<u64>,
    last_seen_ms: u64,
}

/// Per-plugin rate limiter, daily byte quota and circuit breaker.
///
/// One instance is shared by dispatch behind a mutex; tests build their own so
/// fake time and tiny policies never touch global state.
#[derive(Debug)]
pub struct Limiter {
    config: LimitConfig,
    plugins: HashMap<String, PluginState>,
}

impl Limiter {
    pub fn new(policy: &Policy) -> Self {
        Self {
            config: LimitConfig::from_policy(policy),
            plugins: HashMap::new(),
        }
    }

    /// Admits or denies one call, charging the call and `bytes` when admitted.
    ///
    /// Denials never consume the rate window or the byte quota; they are
    /// reported through [`record_outcome`](Self::record_outcome) so the
    /// circuit breaker can still open on repeated abuse.
    pub fn check(&mut self, plugin_id: &str, now_ms: u64, bytes: u64) -> Result<(), LimitDenial> {
        if !is_trackable(plugin_id) {
            return Ok(());
        }

        let config = self.config;
        let state = self.state_for(plugin_id);

        while state
            .calls
            .front()
            .is_some_and(|oldest| oldest.saturating_add(RATE_WINDOW_MS) <= now_ms)
        {
            state.calls.pop_front();
        }

        if let Some(open_until) = state.circuit_open_until_ms {
            if open_until > now_ms {
                return Err(LimitDenial::new(
                    LimitReasonCode::CircuitOpen,
                    format!(
                        "Plugin circuit is open for another {} ms after repeated denials.",
                        open_until - now_ms
                    ),
                ));
            }
        }

        if state.calls.len() >= config.calls_per_minute {
            return Err(LimitDenial::new(
                LimitReasonCode::RateLimited,
                format!(
                    "Plugin exceeded {} calls per {} seconds.",
                    config.calls_per_minute,
                    RATE_WINDOW_MS / 1_000
                ),
            ));
        }

        ensure_day(state, now_ms);
        charge(state, config, bytes)?;

        state.calls.push_back(now_ms);
        state.last_seen_ms = now_ms;
        Ok(())
    }

    /// Charges bytes against the current UTC day without consuming a call.
    ///
    /// Used for read results whose content length is only known after the
    /// bounded read: the call was already charged by [`check`](Self::check).
    pub fn charge_bytes(
        &mut self,
        plugin_id: &str,
        now_ms: u64,
        bytes: u64,
    ) -> Result<(), LimitDenial> {
        if !is_trackable(plugin_id) || bytes == 0 {
            return Ok(());
        }

        let config = self.config;
        let state = self.state_for(plugin_id);
        ensure_day(state, now_ms);
        charge(state, config, bytes)?;
        state.last_seen_ms = now_ms;
        Ok(())
    }

    /// Records how the call turned out. Consecutive denials open the circuit
    /// for the cooldown; a success closes it and clears the counter. A denial
    /// observed while the circuit is already open does not extend it, so
    /// retries during the cooldown cannot keep a plugin locked out forever.
    pub fn record_outcome(&mut self, plugin_id: &str, now_ms: u64, denied: bool) {
        if !is_trackable(plugin_id) {
            return;
        }

        let config = self.config;
        let state = self.state_for(plugin_id);
        state.last_seen_ms = now_ms;

        if denied {
            if state
                .circuit_open_until_ms
                .is_some_and(|open_until| open_until > now_ms)
            {
                return;
            }

            state.consecutive_denials = state.consecutive_denials.saturating_add(1);
            if state.consecutive_denials >= config.circuit_failure_threshold {
                state.circuit_open_until_ms =
                    Some(now_ms.saturating_add(config.circuit_cooldown_ms));
            }
        } else {
            state.consecutive_denials = 0;
            state.circuit_open_until_ms = None;
        }
    }

    /// Returns the entry for `plugin_id`, evicting the least recently seen
    /// plugin when the tracked set is full.
    fn state_for(&mut self, plugin_id: &str) -> &mut PluginState {
        if !self.plugins.contains_key(plugin_id) && self.plugins.len() >= MAX_TRACKED_PLUGINS {
            if let Some(oldest) = self
                .plugins
                .iter()
                .min_by_key(|(_, state)| state.last_seen_ms)
                .map(|(id, _)| id.clone())
            {
                self.plugins.remove(&oldest);
            }
        }

        self.plugins.entry(plugin_id.to_owned()).or_default()
    }
}

/// Shared process-wide limiter. State resets with the isolated process.
static LIMITER: OnceLock<Mutex<Limiter>> = OnceLock::new();

pub(crate) fn global_limiter(policy: &Policy) -> &'static Mutex<Limiter> {
    LIMITER.get_or_init(|| Mutex::new(Limiter::new(policy)))
}

/// Locks the limiter and recovers from a poisoned mutex. A panic elsewhere
/// must not turn every later call into a panic of its own.
pub(crate) fn lock_limiter(limiter: &Mutex<Limiter>) -> std::sync::MutexGuard<'_, Limiter> {
    limiter
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
}

fn is_trackable(plugin_id: &str) -> bool {
    !plugin_id.is_empty() && plugin_id.len() <= MAX_PLUGIN_ID_BYTES
}

/// Resets the byte counter when the UTC day key changes.
fn ensure_day(state: &mut PluginState, now_ms: u64) {
    let day_key = now_ms / QUOTA_WINDOW_MS;
    if state.day_key != Some(day_key) {
        state.day_key = Some(day_key);
        state.bytes_used = 0;
    }
}

fn charge(state: &mut PluginState, config: LimitConfig, bytes: u64) -> Result<(), LimitDenial> {
    if bytes == 0 {
        return Ok(());
    }

    let remaining = config.bytes_per_day.saturating_sub(state.bytes_used);
    if bytes > remaining {
        return Err(LimitDenial::new(
            LimitReasonCode::QuotaExceeded,
            format!("Plugin daily byte quota exceeded: {bytes} requested, {remaining} remaining."),
        ));
    }

    state.bytes_used = state.bytes_used.saturating_add(bytes);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn policy_with(configure: impl FnOnce(&mut Policy)) -> Policy {
        let mut policy = default_policy();
        configure(&mut policy);
        policy
    }

    #[test]
    fn calls_over_the_per_minute_limit_are_denied_until_the_window_slides() {
        let policy = policy_with(|policy| policy.calls_per_minute = 2);
        let mut limiter = Limiter::new(&policy);

        assert!(limiter.check("orbit.example.reader", 0, 0).is_ok());
        assert!(limiter.check("orbit.example.reader", 1_000, 0).is_ok());

        let denial = limiter.check("orbit.example.reader", 2_000, 0).unwrap_err();
        assert_eq!(denial.reason_code(), "rate_limited");

        // The call at 0 expires at 60_000, so exactly one slot is free again.
        assert!(limiter.check("orbit.example.reader", 60_000, 0).is_ok());
        // The call at 1_000 expires at 61_000.
        let denial = limiter
            .check("orbit.example.reader", 60_500, 0)
            .unwrap_err();
        assert_eq!(denial.reason_code(), "rate_limited");
        assert!(limiter.check("orbit.example.reader", 61_000, 0).is_ok());
    }

    #[test]
    fn limits_are_per_plugin() {
        let policy = policy_with(|policy| policy.calls_per_minute = 1);
        let mut limiter = Limiter::new(&policy);

        assert!(limiter.check("orbit.example.one", 0, 0).is_ok());
        assert!(limiter.check("orbit.example.one", 0, 0).is_err());
        assert!(limiter.check("orbit.example.two", 0, 0).is_ok());
    }

    #[test]
    fn bytes_over_the_daily_quota_are_denied_and_reset_on_the_next_day() {
        let policy = policy_with(|policy| policy.bytes_per_day = 10);
        let mut limiter = Limiter::new(&policy);
        let next_day = QUOTA_WINDOW_MS;

        assert!(limiter.check("orbit.example.reader", 0, 6).is_ok());

        let denial = limiter.check("orbit.example.reader", 1_000, 5).unwrap_err();
        assert_eq!(denial.reason_code(), "quota_exceeded");

        // A new UTC day key resets the counter.
        assert!(limiter.check("orbit.example.reader", next_day, 5).is_ok());
        let denial = limiter
            .check("orbit.example.reader", next_day + 1, 6)
            .unwrap_err();
        assert_eq!(denial.reason_code(), "quota_exceeded");
    }

    #[test]
    fn post_read_byte_charges_respect_the_quota() {
        let policy = policy_with(|policy| policy.bytes_per_day = 10);
        let mut limiter = Limiter::new(&policy);

        assert!(limiter.check("orbit.example.reader", 0, 0).is_ok());
        assert!(limiter.charge_bytes("orbit.example.reader", 0, 4).is_ok());
        assert!(limiter.charge_bytes("orbit.example.reader", 0, 6).is_ok());

        let denial = limiter
            .charge_bytes("orbit.example.reader", 0, 1)
            .unwrap_err();
        assert_eq!(denial.reason_code(), "quota_exceeded");
    }

    #[test]
    fn circuit_opens_after_the_failure_threshold_and_closes_after_cooldown() {
        let policy = policy_with(|policy| {
            policy.circuit_failure_threshold = 2;
            policy.circuit_cooldown_ms = 1_000;
        });
        let mut limiter = Limiter::new(&policy);

        limiter.record_outcome("orbit.example.reader", 0, true);
        assert!(limiter.check("orbit.example.reader", 0, 0).is_ok());

        limiter.record_outcome("orbit.example.reader", 0, true);
        let denial = limiter.check("orbit.example.reader", 500, 0).unwrap_err();
        assert_eq!(denial.reason_code(), "circuit_open");

        // A denial during the cooldown must not extend it.
        limiter.record_outcome("orbit.example.reader", 500, true);
        assert!(limiter.check("orbit.example.reader", 1_000, 0).is_ok());

        limiter.record_outcome("orbit.example.reader", 1_000, false);
        assert!(limiter.check("orbit.example.reader", 1_001, 0).is_ok());
    }

    #[test]
    fn zero_limits_fail_closed() {
        let mut limiter = Limiter::new(&policy_with(|policy| policy.calls_per_minute = 0));
        let denial = limiter.check("orbit.example.reader", 0, 0).unwrap_err();
        assert_eq!(denial.reason_code(), "rate_limited");

        let mut limiter = Limiter::new(&policy_with(|policy| policy.bytes_per_day = 0));
        assert!(limiter.check("orbit.example.reader", 0, 0).is_ok());
        let denial = limiter.check("orbit.example.reader", 0, 1).unwrap_err();
        assert_eq!(denial.reason_code(), "quota_exceeded");
    }

    #[test]
    fn dispatch_denies_the_second_call_with_a_reason_code_and_still_audits_it() {
        let policy = policy_with(|policy| policy.calls_per_minute = 1);
        let limiter = Mutex::new(Limiter::new(&policy));

        let call = |params: serde_json::Value| -> serde_json::Value {
            let raw = json!({
                "id": "limits",
                "method": "validateManifest",
                "params": params,
            })
            .to_string();
            serde_json::from_str(&dispatch_json_with(&raw, &policy, &limiter))
                .expect("dispatch returns JSON")
        };

        let manifest = json!({
            "pluginId": "orbit.example.limited",
            "version": "1.0.0",
            "permissions": ["files.read"],
        });

        let first = call(json!({ "manifest": manifest.clone() }));
        assert_eq!(first["result"]["ok"], true, "{first}");

        let second = call(json!({ "manifest": manifest }));
        assert_eq!(second["ok"], true, "{second}");
        assert_eq!(second["result"]["ok"], false, "{second}");
        assert_eq!(second["result"]["reasonCode"], "rate_limited", "{second}");
        assert_eq!(second["result"]["audit"]["decision"], "deny", "{second}");
        assert_eq!(
            second["result"]["audit"]["reasonCode"], "rate_limited",
            "{second}"
        );
        assert_eq!(
            second["result"]["audit"]["pluginId"], "orbit.example.limited",
            "{second}"
        );
    }

    #[test]
    fn a_valid_plugin_under_the_limits_is_unaffected() {
        let policy = default_policy();
        let limiter = Mutex::new(Limiter::new(&policy));

        let call = |method: &str, params: serde_json::Value| -> serde_json::Value {
            let raw = json!({ "id": "limits", "method": method, "params": params }).to_string();
            serde_json::from_str(&dispatch_json_with(&raw, &policy, &limiter))
                .expect("dispatch returns JSON")
        };

        let manifest = json!({
            "pluginId": "orbit.example.allowed",
            "version": "1.0.0",
            "permissions": ["files.read"],
        });

        for _ in 0..3 {
            let response = call("validateManifest", json!({ "manifest": manifest }));
            assert_eq!(response["result"]["ok"], true, "{response}");
            assert_eq!(response["result"]["audit"]["decision"], "allow");
        }
    }
}
