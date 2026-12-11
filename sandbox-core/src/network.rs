use super::*;
use core::net::IpAddr;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::borrow::Cow;
use std::time::Instant;

/// Default redirect budget for one mediated fetch.
pub(crate) const DEFAULT_MAX_NETWORK_REDIRECTS: u32 = 5;
/// Hard ceiling for a configured redirect budget.
pub(crate) const MAX_NETWORK_REDIRECTS: u32 = 20;
/// Default response cap for one mediated fetch: 1 MiB.
pub(crate) const DEFAULT_MAX_NETWORK_RESPONSE_BYTES: usize = 1024 * 1024;
/// Hard ceiling for a configured response cap: 64 MiB.
pub(crate) const MAX_NETWORK_RESPONSE_BYTES: usize = 64 * 1024 * 1024;
/// Default wall-clock budget for one mediated fetch: 20 s.
pub(crate) const DEFAULT_NETWORK_TIMEOUT_MS: u64 = 20_000;
/// Hard ceiling for a configured timeout: 2 min.
pub(crate) const MAX_NETWORK_TIMEOUT_MS: u64 = 120_000;
/// Content types a mediated fetch may return by default.
pub(crate) const DEFAULT_ALLOWED_NETWORK_CONTENT_TYPES: [&str; 3] =
    ["text/plain", "text/markdown", "application/json"];
/// Most content types a policy may allow.
pub(crate) const MAX_NETWORK_CONTENT_TYPES: usize = 32;
/// Most addresses one `network.request` may pin a hostname to.
pub(crate) const MAX_RESOLVED_ADDRESSES: usize = 16;
/// Methods a mediated fetch may use.
const NETWORK_METHODS: [&str; 6] = ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE"];
/// Methods whose approval binds only the normalized URL.
const BODYLESS_METHODS: [&str; 2] = ["GET", "HEAD"];


#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct NetworkParams {
    url: String,
    #[serde(default)]
    plugin_id: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct NetworkReport {
    ok: bool,
    normalized_url: Option<String>,
    errors: Vec<String>,
    policy_version: u32,
    audit: AuditRecord,
}

pub(crate) fn validate_network_report(params: &NetworkParams, policy: &Policy) -> NetworkReport {
    let started = Instant::now();
    let result = validate_network_value(&params.url, policy);
    let (ok, normalized_url, errors) = match result {
        Ok(url) => (true, Some(url), Vec::new()),
        Err((code, message)) => (false, None, vec![format!("{code}: {message}")]),
    };
    let reason_code = if ok { "valid_url" } else { "invalid_url" };

    NetworkReport {
        ok,
        normalized_url,
        errors,
        policy_version: policy.version,
        audit: audit_record(
            params.plugin_id.as_deref().unwrap_or(""),
            "network.validate",
            if ok { "allow" } else { "deny" },
            reason_code,
            Some("network.access"),
            Some(&params.url),
            0,
            started,
            policy,
        ),
    }
}

/// Lowercases ASCII characters only, borrowing when the value is already
/// lowercase (the common case) instead of always allocating.
fn lowercase_ascii(value: &str) -> Cow<'_, str> {
    if value.bytes().any(|byte| byte.is_ascii_uppercase()) {
        Cow::Owned(value.to_ascii_lowercase())
    } else {
        Cow::Borrowed(value)
    }
}

/// Canonical hostname used for classification and for the normalized URL:
/// IDNA dot variants fold to `.`, one trailing FQDN dot is dropped, and ASCII
/// letters are lowercased. Other non-ASCII characters are kept so hostname
/// validation still rejects them instead of silently accepting a homoglyph.
fn canonicalize_host(host: &str) -> Cow<'_, str> {
    let needs_dot_mapping = host
        .chars()
        .any(|ch| matches!(ch, '\u{3002}' | '\u{ff0e}' | '\u{ff61}'));
    let needs_trim = host.ends_with('.');
    let needs_lowercase = host.bytes().any(|byte| byte.is_ascii_uppercase());

    if !needs_dot_mapping && !needs_trim && !needs_lowercase {
        return Cow::Borrowed(host);
    }

    let mapped: String = host
        .chars()
        .map(|ch| match ch {
            '\u{3002}' | '\u{ff0e}' | '\u{ff61}' => '.',
            other => other,
        })
        .collect();
    let trimmed = mapped.strip_suffix('.').unwrap_or(&mapped);

    Cow::Owned(trimmed.to_ascii_lowercase())
}

/// Normalized authority: a lowercase host and the raw port digits, if any.
type HostPort<'a> = (Cow<'a, str>, Option<&'a str>);

fn parse_host_port(authority: &str) -> Result<HostPort<'_>, (&'static str, String)> {
    if authority.is_empty() {
        return Err(("invalid_url", "URL authority is empty.".to_owned()));
    }

    if authority.contains('@') {
        return Err((
            "userinfo_not_allowed",
            "URLs must not contain credentials or userinfo.".to_owned(),
        ));
    }

    if authority.starts_with('[') {
        let Some(end) = authority.find(']') else {
            return Err(("invalid_url", "IPv6 host is missing its closing bracket.".to_owned()));
        };

        let host = &authority[1..end];
        let rest = &authority[end + 1..];

        if host.is_empty()
            || !host
                .chars()
                .all(|ch| ch.is_ascii_hexdigit() || matches!(ch, ':' | '.'))
        {
            return Err(("invalid_url", "IPv6 host is invalid.".to_owned()));
        }

        let port = if rest.is_empty() {
            None
        } else if let Some(port) = rest.strip_prefix(':') {
            validate_port(port)?;
            Some(port)
        } else {
            return Err(("invalid_url", "Unexpected characters after IPv6 host.".to_owned()));
        };

        return Ok((lowercase_ascii(host), port));
    }

    let (host, port) = match authority.rsplit_once(':') {
        Some((host, port)) if !host.contains(':') => {
            validate_port(port)?;
            (host, Some(port))
        }
        _ => (authority, None),
    };

    if host.is_empty() {
        return Err(("invalid_url", "URL host is empty.".to_owned()));
    }

    Ok((canonicalize_host(host), port))
}

/// Rejects non-numeric, zero and out-of-range ports. Every port in
/// `1..=65535` is accepted on an allowlisted host: the policy allowlist is
/// host-based, so it does not restrict the port, and 443 is only the HTTPS
/// default. Port digits are preserved verbatim in the normalized URL, so
/// `:0443` and `:443` bind separate approvals (more restrictive, never less).
fn validate_port(port: &str) -> Result<(), (&'static str, String)> {
    if port.is_empty() || !port.chars().all(|ch| ch.is_ascii_digit()) {
        return Err(("invalid_url", "URL port must be numeric.".to_owned()));
    }

    match port.parse::<u16>() {
        Ok(0) | Err(_) => Err(("invalid_url", "URL port must be between 1 and 65535.".to_owned())),
        Ok(_) => Ok(()),
    }
}

pub(crate) fn is_valid_hostname(host: &str) -> bool {
    if host.is_empty() || host.len() > 253 {
        return false;
    }

    host.split('.').all(|label| {
        !label.is_empty()
            && label.len() <= 63
            && !label.starts_with('-')
            && !label.ends_with('-')
            && label
                .chars()
                .all(|ch| ch.is_ascii_alphanumeric() || ch == '-')
    })
}

/// Parses one numeric IPv4 component the way `inet_aton` does: decimal,
/// `0`-prefixed octal and `0x`-prefixed hexadecimal are all accepted.
fn parse_ipv4_part(part: &str) -> Option<u32> {
    if part.is_empty() {
        return None;
    }

    let (digits, radix) =
        if let Some(hex) = part.strip_prefix("0x").or_else(|| part.strip_prefix("0X")) {
            (hex, 16)
        } else if part.len() > 1 && part.starts_with('0') {
            (&part[1..], 8)
        } else {
            (part, 10)
        };

    if digits.is_empty() || !digits.chars().all(|ch| ch.is_digit(radix)) {
        return None;
    }

    u32::from_str_radix(digits, radix).ok()
}

/// One IPv4 component read as plain decimal, the way Java's resolver reads
/// every part (so `0127.0.0.1` is 127.0.0.1, not octal 87.0.0.1).
fn parse_decimal_ipv4_part(part: &str) -> Option<u32> {
    if part.is_empty() || !part.bytes().all(|byte| byte.is_ascii_digit()) {
        return None;
    }
    part.parse().ok()
}

/// Parses the short and long IPv4 forms `inet_aton` accepts (`127.1`,
/// `2130706433`, `0x7f.0.0.1`) into four octets. Hostnames return `None`.
fn parse_ipv4(host: &str) -> Option<[u8; 4]> {
    parse_ipv4_with(host, parse_ipv4_part)
}

fn parse_ipv4_with(host: &str, parse_part: fn(&str) -> Option<u32>) -> Option<[u8; 4]> {
    let parts: Vec<&str> = host.split('.').collect();

    if parts.is_empty() || parts.len() > 4 {
        return None;
    }

    let mut values = Vec::with_capacity(parts.len());
    for part in parts {
        values.push(parse_part(part)?);
    }

    let last = values.pop()?;

    if values.iter().any(|value| *value > 0xff) {
        return None;
    }

    let remaining = 4 - values.len();
    let max_last = match remaining {
        1 => 0xff,
        2 => 0xffff,
        3 => 0xff_ffff,
        4 => u32::MAX,
        _ => return None,
    };

    if last > max_last {
        return None;
    }

    let mut octets = [0u8; 4];
    for (index, value) in values.iter().enumerate() {
        octets[index] = *value as u8;
    }
    let last_bytes = last.to_be_bytes();
    octets[values.len()..].copy_from_slice(&last_bytes[4 - remaining..]);
    Some(octets)
}

/// IPv4 blocks that must never be fetched: everything that is not global
/// unicast (private, loopback, link-local, shared, documentation, benchmarking,
/// multicast and reserved space). `255.255.255.255` is inside `240.0.0.0/4`.
const BLOCKED_IPV4_BLOCKS: [([u8; 4], u32); 14] = [
    ([0, 0, 0, 0], 8),        // "this network"
    ([10, 0, 0, 0], 8),       // private
    ([100, 64, 0, 0], 10),    // carrier-grade NAT, which carries metadata endpoints
    ([127, 0, 0, 0], 8),      // loopback
    ([169, 254, 0, 0], 16),   // link-local, including 169.254.169.254 cloud metadata
    ([172, 16, 0, 0], 12),    // private
    ([192, 0, 0, 0], 24),     // IETF protocol assignments
    ([192, 0, 2, 0], 24),     // TEST-NET-1
    ([192, 168, 0, 0], 16),   // private
    ([198, 18, 0, 0], 15),    // benchmarking
    ([198, 51, 100, 0], 24),  // TEST-NET-2
    ([203, 0, 113, 0], 24),   // TEST-NET-3
    ([224, 0, 0, 0], 4),      // multicast
    ([240, 0, 0, 0], 4),      // reserved, including 255.255.255.255 broadcast
];

fn is_private_ipv4(octets: [u8; 4]) -> bool {
    let address = u32::from_be_bytes(octets);

    BLOCKED_IPV4_BLOCKS.iter().any(|(network, prefix)| {
        // A /0 block would have no significant bits; checked_shl keeps that
        // case from shifting by 32.
        let mask = u32::MAX.checked_shl(32 - prefix).unwrap_or(0);
        address & mask == u32::from_be_bytes(*network) & mask
    })
}

fn parse_ipv6_side(side: &str) -> Option<Vec<u16>> {
    if side.is_empty() {
        return Some(Vec::new());
    }

    side.split(':')
        .map(|group| {
            if group.is_empty() || group.len() > 4 {
                return None;
            }
            u16::from_str_radix(group, 16).ok()
        })
        .collect()
}

/// Parses an IPv6 literal (brackets already removed) into eight groups,
/// including compressed `::` forms and an embedded IPv4 tail.
fn parse_ipv6_groups(host: &str) -> Option<[u16; 8]> {
    if host.is_empty() || !host.contains(':') {
        return None;
    }

    // Fold an embedded IPv4 tail into two hex groups so the rest parses as
    // pure IPv6: `::ffff:127.0.0.1` becomes `::ffff:7f00:1`.
    let mut normalized = Cow::Borrowed(host);
    if let Some((head, tail)) = host.rsplit_once(':') {
        if tail.contains('.') {
            let octets = parse_ipv4(tail)?;
            let high = (u16::from(octets[0]) << 8) | u16::from(octets[1]);
            let low = (u16::from(octets[2]) << 8) | u16::from(octets[3]);
            normalized = Cow::Owned(format!("{head}:{high:x}:{low:x}"));
        }
    }

    let (left, right) = match normalized.split_once("::") {
        Some((left, right)) => {
            if right.contains("::") {
                return None;
            }
            (left, Some(right))
        }
        None => (normalized.as_ref(), None),
    };

    let left_groups = parse_ipv6_side(left)?;
    let right_groups = match right {
        Some(right) => parse_ipv6_side(right)?,
        None => Vec::new(),
    };

    let fill = 8usize.checked_sub(left_groups.len() + right_groups.len())?;
    if right.is_some() {
        // `::` must stand for at least one group.
        if fill == 0 {
            return None;
        }
    } else if fill != 0 {
        return None;
    }

    let mut groups = [0u16; 8];
    groups[..left_groups.len()].copy_from_slice(&left_groups);
    groups[8 - right_groups.len()..].copy_from_slice(&right_groups);
    Some(groups)
}

fn is_private_ipv6(host: &str) -> bool {
    // An embedded IPv4 tail has the same two readings as a plain numeric
    // host; check both before folding it into hex groups.
    if let Some((_, tail)) = host.rsplit_once(':') {
        if tail.contains('.')
            && (parse_ipv4(tail).is_some_and(is_private_ipv4)
                || (tail
                    .bytes()
                    .all(|byte| byte.is_ascii_digit() || byte == b'.')
                    && parse_ipv4_with(tail, parse_decimal_ipv4_part).is_some_and(is_private_ipv4)))
        {
            return true;
        }
    }

    let Some(groups) = parse_ipv6_groups(host) else {
        return false;
    };

    let zero_prefix = |count: usize| groups[..count].iter().all(|group| *group == 0);

    // `::` (unspecified) and `::1` (loopback).
    if zero_prefix(8) || (zero_prefix(7) && groups[7] == 1) {
        return true;
    }

    // fc00::/7 unique local, fe80::/10 link local, ff00::/8 multicast.
    if groups[0] & 0xfe00 == 0xfc00 || groups[0] & 0xffc0 == 0xfe80 || groups[0] & 0xff00 == 0xff00
    {
        return true;
    }

    // 6to4 (2002::/16) embeds the IPv4 destination in groups 1-2, so it is
    // exactly as reachable as that address.
    if groups[0] == 0x2002 {
        return is_private_ipv4([
            (groups[1] >> 8) as u8,
            (groups[1] & 0xff) as u8,
            (groups[2] >> 8) as u8,
            (groups[2] & 0xff) as u8,
        ]);
    }

    // Teredo (2001::/32) tunnels over UDP to an obfuscated client address and
    // is never a legitimate fetch target.
    if groups[0] == 0x2001 && groups[1] == 0 {
        return true;
    }

    // IPv4-mapped (::ffff:0:0/96), deprecated IPv4-compatible (::/96) and
    // NAT64 (64:ff9b::/96) literals all carry an IPv4 target.
    let carries_ipv4 = (zero_prefix(5) && groups[5] == 0xffff)
        || (zero_prefix(6) && (groups[6] != 0 || groups[7] > 1))
        || (groups[0] == 0x64
            && groups[1] == 0xff9b
            && groups[2..6].iter().all(|group| *group == 0));

    carries_ipv4
        && is_private_ipv4([
            (groups[6] >> 8) as u8,
            (groups[6] & 0xff) as u8,
            (groups[7] >> 8) as u8,
            (groups[7] & 0xff) as u8,
        ])
}

/// True when `host` is `suffix` itself or one of its subdomains, ignoring
/// ASCII case.
fn host_is_or_ends_with(host: &str, suffix: &str) -> bool {
    host.eq_ignore_ascii_case(suffix)
        || host
            .len()
            .checked_sub(suffix.len() + 1)
            .is_some_and(|dot| {
                host.as_bytes()[dot] == b'.' && host[dot + 1..].eq_ignore_ascii_case(suffix)
            })
}

fn is_private_host(host: &str) -> bool {
    let canonical = canonicalize_host(host);
    let host = canonical.trim_end_matches('.');

    // Reserved local and intranet suffixes stay denied even when a policy or
    // manifest allowlist names them explicitly.
    if ["localhost", "local", "internal"]
        .iter()
        .any(|suffix| host_is_or_ends_with(host, suffix))
    {
        return true;
    }

    // Numeric hosts have two common readings: inet_aton (octal/hex parts)
    // and Java's resolver (every part decimal). Either reading landing in
    // private space must deny.
    if host
        .bytes()
        .all(|byte| byte.is_ascii_digit() || byte == b'.')
    {
        if let Some(octets) = parse_ipv4_with(host, parse_decimal_ipv4_part) {
            if is_private_ipv4(octets) {
                return true;
            }
        }
    }

    if let Some(octets) = parse_ipv4(host) {
        return is_private_ipv4(octets);
    }

    if is_private_ipv6(host) {
        return true;
    }

    // Well-known metadata aliases that resolve to link-local addresses.
    matches!(
        host.to_ascii_lowercase().as_str(),
        "metadata"
            | "metadata.google.internal"
            | "metadata.goog"
            | "instance-data"
            | "instance-data.ec2.internal"
    )
}

/// True when a literal resolved address falls into a range that must never be
/// fetched. IPv4 goes through the host blocklist directly; IPv6 reuses the host
/// classifier so IPv4-mapped, 6to4, NAT64 and Teredo forms get exactly the same
/// embedded-IPv4 treatment as a URL host.
fn is_blocked_resolved_address(address: IpAddr) -> bool {
    match address {
        IpAddr::V4(ipv4) => is_private_ipv4(ipv4.octets()),
        IpAddr::V6(ipv6) => is_private_ipv6(&ipv6.to_string()),
    }
}

/// Validates the addresses a `network.request` hostname resolved to. Every
/// entry must already be a literal IPv4 or IPv6 string (no hostname, CIDR,
/// port, brackets or zone id) and none may be in a blocked range. An empty
/// list is valid: it only means the host has not resolved the name yet.
fn validate_resolved_addresses(addresses: &[String]) -> Result<(), (&'static str, String)> {
    if addresses.len() > MAX_RESOLVED_ADDRESSES {
        return Err((
            "resolved_address_invalid",
            format!(
                "resolvedAddresses has {} entries; limit is {MAX_RESOLVED_ADDRESSES}.",
                addresses.len()
            ),
        ));
    }

    for entry in addresses {
        let Ok(address) = entry.parse::<IpAddr>() else {
            return Err((
                "resolved_address_invalid",
                format!("resolvedAddresses entry is not a literal IPv4 or IPv6 address: {entry:?}"),
            ));
        };

        if is_blocked_resolved_address(address) {
            return Err((
                "resolved_address_not_allowed",
                format!("Resolved address is private, loopback, link-local or reserved: {address}"),
            ));
        }
    }

    Ok(())
}

fn host_is_allowed(host: &str, policy: &Policy) -> bool {
    if policy
        .allowed_network_hosts
        .iter()
        .any(|allowed| allowed == "*")
    {
        return true;
    }

    policy.allowed_network_hosts.iter().any(|allowed| {
        // `host` is already lowercase; compare case-insensitively instead of
        // lowercasing the allowlist entry and formatting a suffix per entry.
        host.eq_ignore_ascii_case(allowed) || {
            let Some(dot) = host.len().checked_sub(allowed.len() + 1) else {
                return false;
            };
            host.as_bytes()[dot] == b'.' && host[dot + 1..].eq_ignore_ascii_case(allowed)
        }
    })
}

/// True when `host` matches one manifest allowlist entry exactly, or a
/// `*.suffix` entry as a real subdomain: `a.example.com` matches
/// `*.example.com`, while `evilexample.com` and `example.com.evil` do not.
pub(crate) fn host_matches_allowlist(host: &str, allowlist: &[&str]) -> bool {
    allowlist.iter().any(|entry| {
        if let Some(suffix) = entry.strip_prefix("*.") {
            if suffix.is_empty() {
                return false;
            }
            let suffix = suffix.to_ascii_lowercase();
            let Some(prefix) = host.strip_suffix(&suffix) else {
                return false;
            };
            prefix.ends_with('.') && !prefix.is_empty()
        } else {
            host.eq_ignore_ascii_case(entry)
        }
    })
}

/// A request body digest as the trusted host formats it: exactly 64
/// lowercase hex characters. The core never hashes the body itself.
pub(crate) fn is_valid_body_hash(hash: &str) -> bool {
    hash.len() == 64
        && hash
            .bytes()
            .all(|byte| matches!(byte, b'0'..=b'9' | b'a'..=b'f'))
}

/// Host of an already-normalized URL: authority without port or brackets.
fn normalized_host(url: &str) -> Option<&str> {
    let rest = url.split_once("://")?.1;
    let authority_end = rest
        .find(|ch| ['/', '?', '#'].contains(&ch))
        .unwrap_or(rest.len());
    let authority = &rest[..authority_end];

    if let Some(rest) = authority.strip_prefix('[') {
        return rest.split(']').next().filter(|host| !host.is_empty());
    }

    match authority.rsplit_once(':') {
        Some((host, port))
            if !host.contains(':') && port.bytes().all(|byte| byte.is_ascii_digit()) =>
        {
            Some(host)
        }
        _ => Some(authority),
    }
}

fn reject_field<T>(
    value: &Option<T>,
    operation: &str,
    field: &str,
) -> Result<(), (&'static str, String)> {
    if value.is_some() {
        return Err((
            "unexpected_resource_field",
            format!("{operation} does not accept resource.{field}."),
        ));
    }
    Ok(())
}

/// What a validated network operation contributes to authorization.
#[derive(Debug)]
pub(crate) struct NetworkOperationPlan {
    /// URL after the shared network normalization.
    pub(crate) normalized_url: String,
    /// Exact resource an approval must cover: the URL for GET/HEAD, or
    /// `<url>#<bodyHash>` for a method that carries a body.
    pub(crate) approval_resource: String,
}

fn is_valid_content_type(value: &str) -> bool {
    if value.is_empty() || value.len() > 64 {
        return false;
    }

    let Some((kind, subtype)) = value.split_once('/') else {
        return false;
    };

    if kind.is_empty() || subtype.is_empty() || subtype.contains('/') {
        return false;
    }

    // Lowercase MIME tokens only: no wildcards, parameters or uppercase.
    value.bytes().all(|byte| {
        byte.is_ascii_lowercase()
            || byte.is_ascii_digit()
            || matches!(
                byte,
                b'!' | b'#' | b'$' | b'&' | b'^' | b'_' | b'.' | b'+' | b'-' | b'/'
            )
    })
}

/// Checks the network policy numbers. Zero and absurd values fail closed:
/// a policy that disables a budget must be rejected instead of silently
/// turning into an unbounded fetch.
pub(crate) fn validate_network_policy(policy: &Policy) -> Result<(), (&'static str, String)> {
    if policy.max_network_redirects == 0 || policy.max_network_redirects > MAX_NETWORK_REDIRECTS {
        return Err((
            "network_policy_invalid",
            format!("maxNetworkRedirects must be between 1 and {MAX_NETWORK_REDIRECTS}."),
        ));
    }

    if policy.max_network_response_bytes == 0
        || policy.max_network_response_bytes > MAX_NETWORK_RESPONSE_BYTES
    {
        return Err((
            "network_policy_invalid",
            format!("maxNetworkResponseBytes must be between 1 and {MAX_NETWORK_RESPONSE_BYTES}."),
        ));
    }

    if policy.network_timeout_ms == 0 || policy.network_timeout_ms > MAX_NETWORK_TIMEOUT_MS {
        return Err((
            "network_policy_invalid",
            format!("networkTimeoutMs must be between 1 and {MAX_NETWORK_TIMEOUT_MS}."),
        ));
    }

    if policy.allowed_network_content_types.is_empty()
        || policy.allowed_network_content_types.len() > MAX_NETWORK_CONTENT_TYPES
    {
        return Err((
            "network_policy_invalid",
            format!(
                "allowedNetworkContentTypes must have between 1 and {MAX_NETWORK_CONTENT_TYPES} entries."
            ),
        ));
    }

    if let Some(content_type) = policy
        .allowed_network_content_types
        .iter()
        .find(|content_type| !is_valid_content_type(content_type))
    {
        return Err((
            "network_policy_invalid",
            format!(
                "allowedNetworkContentTypes entry is not a lowercase MIME type: {content_type}"
            ),
        ));
    }

    Ok(())
}

/// Validates one mediated `network.request` and returns what the approval
/// must be bound to. The manifest must already have passed
/// [`validate_manifest`](crate::validate_manifest), but a missing allowlist
/// simply allows no host.
pub(crate) fn plan_network_operation(
    resource: &ResourceRequest,
    manifest: &Value,
    policy: &Policy,
) -> Result<NetworkOperationPlan, (&'static str, String)> {
    validate_network_policy(policy)?;

    reject_field(&resource.path, "network.request", "path")?;
    reject_field(&resource.content, "network.request", "content")?;
    reject_field(&resource.content_hash, "network.request", "contentHash")?;
    reject_field(&resource.query, "network.request", "query")?;
    reject_field(&resource.max_results, "network.request", "maxResults")?;
    reject_field(&resource.max_depth, "network.request", "maxDepth")?;

    let Some(url) = resource.url.as_deref() else {
        return Err((
            "missing_resource",
            "A network operation requires a URL.".to_owned(),
        ));
    };

    let normalized_url = validate_network_value(url, policy)?;

    let Some(host) = normalized_host(&normalized_url) else {
        return Err((
            "invalid_url",
            "URL host could not be normalized.".to_owned(),
        ));
    };

    let allowlist: Vec<&str> = manifest
        .get("networkAllowlist")
        .and_then(Value::as_array)
        .map(|entries| entries.iter().filter_map(Value::as_str).collect())
        .unwrap_or_default();

    if !host_matches_allowlist(host, &allowlist) {
        return Err((
            "host_not_allowlisted",
            format!("URL host is not in the plugin network allowlist: {host}"),
        ));
    }

    // The allowlist stays keyed on the original hostname. Independently pin
    // every address the name resolved to, so a DNS answer cannot point an
    // allowlisted host at a private address (DNS rebinding / SSRF).
    if let Some(addresses) = resource.resolved_addresses.as_deref() {
        validate_resolved_addresses(addresses)?;
    }

    let requested_method = resource.method.as_deref().unwrap_or("GET");
    let method = requested_method.trim().to_ascii_uppercase();

    if !NETWORK_METHODS.contains(&method.as_str()) {
        return Err((
            "invalid_method",
            format!(
                "Unsupported network method: {requested_method:?} (expected one of {}).",
                NETWORK_METHODS.join(", ")
            ),
        ));
    }

    let approval_resource = if BODYLESS_METHODS.contains(&method.as_str()) {
        if resource.body_hash.is_some() {
            return Err((
                "unexpected_resource_field",
                format!("{method} does not accept resource.bodyHash."),
            ));
        }
        normalized_url.clone()
    } else {
        let Some(body_hash) = resource.body_hash.as_deref() else {
            return Err((
                "body_hash_required",
                format!("{method} requires the host-computed bodyHash."),
            ));
        };

        if !is_valid_body_hash(body_hash) {
            return Err((
                "body_hash_invalid",
                "bodyHash must be 64 lowercase hex characters.".to_owned(),
            ));
        }

        format!("{normalized_url}#{body_hash}")
    };

    Ok(NetworkOperationPlan {
        normalized_url,
        approval_resource,
    })
}

/// Normalizes the resource a `network.request` approval is bound to. The
/// expected resource decides the shape: a body-carrying request requires
/// `<url>#<bodyHash>`, GET/HEAD keep the plain URL.
pub(crate) fn normalize_network_approval_resource(
    resource: &str,
    expected: &str,
    policy: &Policy,
) -> Result<String, (&'static str, String)> {
    if !expected.contains('#') {
        return validate_network_value(resource, policy);
    }

    let Some((url, body_hash)) = resource.rsplit_once('#') else {
        return Err((
            "approval_resource_invalid",
            "A body-carrying network approval must be bound to <url>#<bodyHash>.".to_owned(),
        ));
    };

    if !is_valid_body_hash(body_hash) {
        return Err((
            "approval_resource_invalid",
            "Approval evidence is bound to an invalid body hash.".to_owned(),
        ));
    }

    let normalized = validate_network_value(url, policy)?;
    Ok(format!("{normalized}#{body_hash}"))
}

pub(crate) fn validate_network_value(url: &str, policy: &Policy) -> Result<String, (&'static str, String)> {
    if url.is_empty() {
        return Err(("invalid_url", "URL must not be empty.".to_owned()));
    }

    if url.len() > policy.max_network_url_bytes {
        return Err((
            "url_too_long",
            format!(
                "URL is {} bytes; limit is {}.",
                url.len(),
                policy.max_network_url_bytes
            ),
        ));
    }

    if url.chars().any(|ch| ch.is_control() || ch.is_whitespace()) {
        return Err((
            "invalid_url",
            "URL must not contain whitespace or control characters.".to_owned(),
        ));
    }

    let Some((scheme, rest)) = url.split_once("://") else {
        return Err((
            "invalid_url",
            "URL must include an explicit scheme and host.".to_owned(),
        ));
    };

    let scheme = lowercase_ascii(scheme);

    if !policy
        .allowed_network_schemes
        .iter()
        .any(|allowed| allowed.as_str() == scheme.as_ref())
    {
        return Err((
            "scheme_not_allowed",
            format!("URL scheme is not allowed: {scheme}"),
        ));
    }

    if rest.is_empty() {
        return Err(("invalid_url", "URL host is empty.".to_owned()));
    }

    let authority_end = rest
        .find(|ch| ['/', '?', '#'].contains(&ch))
        .unwrap_or(rest.len());
    let authority = &rest[..authority_end];
    let (host, port) = parse_host_port(authority)?;

    if host.is_empty() {
        return Err(("invalid_url", "URL host is empty.".to_owned()));
    }

    let bracketed = authority.starts_with('[');
    let host_ok = if bracketed {
        host.chars()
            .all(|ch| ch.is_ascii_hexdigit() || matches!(ch, ':' | '.'))
    } else {
        is_valid_hostname(&host)
    };

    if !host_ok {
        return Err(("invalid_url", "URL host is invalid.".to_owned()));
    }

    // IDN labels are refused rather than decoded: a punycode label can hide
    // dots or an IP literal from every check below, and this validator never
    // decodes it. Unicode dot variants were already folded by the host
    // canonicalization, so a remaining non-ASCII label is also rejected here
    // by `is_valid_hostname`.
    if !bracketed
        && host
            .split('.')
            .any(|label| label.len() >= 4 && label.as_bytes()[..4].eq_ignore_ascii_case(b"xn--"))
    {
        return Err((
            "invalid_url",
            "IDN (punycode) host labels are not allowed.".to_owned(),
        ));
    }

    if is_private_host(&host) {
        return Err((
            "private_host_not_allowed",
            "Private, loopback and link-local hosts are not allowed.".to_owned(),
        ));
    }

    if !host_is_allowed(&host, policy) {
        return Err((
            "host_not_allowed",
            format!("URL host is not on the policy allowlist: {host}"),
        ));
    }

    let path_and_query = &rest[authority_end..];
    let path_and_query = path_and_query.split('#').next().unwrap_or("");

    let port_len = port.map_or(0, |port| port.len() + 1);
    let mut normalized =
        String::with_capacity(scheme.len() + "://".len() + host.len() + port_len + path_and_query.len());
    normalized.push_str(&scheme);
    normalized.push_str("://");
    if host.contains(':') {
        // IPv6 literals must keep their brackets inside a URL authority.
        normalized.push('[');
        normalized.push_str(&host);
        normalized.push(']');
    } else {
        normalized.push_str(&host);
    }
    if let Some(port) = port {
        normalized.push(':');
        normalized.push_str(port);
    }
    normalized.push_str(path_and_query);

    Ok(normalized)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn resource(url: &str) -> ResourceRequest {
        ResourceRequest {
            url: Some(url.to_owned()),
            ..ResourceRequest::default()
        }
    }

    #[test]
    fn ipv6_literals_keep_their_brackets_when_normalized() {
        let policy = crate::default_policy();
        let normalized = validate_network_value("https://[2606:4700:4700::1111]/path", &policy)
            .expect("a public IPv6 literal is allowed");
        assert_eq!(normalized, "https://[2606:4700:4700::1111]/path");
    }

    #[test]
    fn private_ipv6_literals_are_denied() {
        let policy = crate::default_policy();
        assert!(validate_network_value("https://[::1]/", &policy).is_err());
    }

    fn manifest(allowlist: &[&str]) -> Value {
        json!({ "networkAllowlist": allowlist })
    }

    #[test]
    fn wildcard_allowlist_matches_real_subdomains_only() {
        let allowlist = ["*.example.com"];

        assert!(host_matches_allowlist("a.example.com", &allowlist));
        assert!(host_matches_allowlist("a.b.example.com", &allowlist));
        assert!(!host_matches_allowlist("example.com", &allowlist));
        assert!(!host_matches_allowlist("evilexample.com", &allowlist));
        assert!(!host_matches_allowlist("example.com.evil", &allowlist));
    }

    #[test]
    fn exact_allowlist_entry_matches_case_insensitively() {
        assert!(host_matches_allowlist(
            "api.example.com",
            &["API.Example.com"]
        ));
        assert!(!host_matches_allowlist(
            "sub.api.example.com",
            &["api.example.com"]
        ));
    }

    #[test]
    fn ipv4_mapped_and_other_ipv6_forms_are_private() {
        for host in [
            "::1",
            "::",
            "::ffff:127.0.0.1",
            "::ffff:7f00:1",
            "::ffff:169.254.169.254",
            "fe80::1",
            "fd00::1",
            "64:ff9b::7f00:1",
            "2002:7f00:1::",
            "2001::1",
        ] {
            assert!(is_private_host(host), "{host} must be private");
        }

        for host in [
            "2606:4700:4700::1111",
            "::ffff:8.8.8.8",
            "2002:808:808::",
            "2001:4860:4860::8888",
        ] {
            assert!(!is_private_host(host), "{host} must not be private");
        }
    }

    #[test]
    fn short_and_encoded_ipv4_forms_are_private() {
        for host in [
            "127.0.0.1",
            "127.1",
            "2130706433",
            "0x7f.0.0.1",
            "0177.0.0.1",
            // Octal reading is 87.0.0.1, but Java resolves it as 127.0.0.1.
            "0127.0.0.1",
        ] {
            assert!(is_private_host(host), "{host} must be private");
        }
    }

    #[test]
    fn zero_network_limits_fail_closed() {
        let cases: [fn(&mut Policy); 4] = [
            |policy| policy.max_network_redirects = 0,
            |policy| policy.max_network_response_bytes = 0,
            |policy| policy.network_timeout_ms = 0,
            |policy| policy.allowed_network_content_types.clear(),
        ];

        for configure in cases {
            let mut policy = default_policy();
            configure(&mut policy);
            let denial = plan_network_operation(
                &resource("https://api.example.com/x"),
                &manifest(&["api.example.com"]),
                &policy,
            )
            .expect_err("zero limits must fail closed");
            assert_eq!(denial.0, "network_policy_invalid");
        }
    }

    #[test]
    fn absurd_network_limits_fail_closed() {
        let cases: [fn(&mut Policy); 4] = [
            |policy| policy.max_network_redirects = MAX_NETWORK_REDIRECTS + 1,
            |policy| policy.max_network_response_bytes = MAX_NETWORK_RESPONSE_BYTES + 1,
            |policy| policy.network_timeout_ms = MAX_NETWORK_TIMEOUT_MS + 1,
            |policy| policy.allowed_network_content_types = vec!["text/*".to_owned()],
        ];

        for configure in cases {
            let mut policy = default_policy();
            configure(&mut policy);
            let denial = plan_network_operation(
                &resource("https://api.example.com/x"),
                &manifest(&["api.example.com"]),
                &policy,
            )
            .expect_err("absurd limits must fail closed");
            assert_eq!(denial.0, "network_policy_invalid");
        }
    }
}
