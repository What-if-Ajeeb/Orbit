use super::*;
use serde::{Deserialize, Serialize};
use std::time::Instant;

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct NetworkParams {
    url: String,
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
            "",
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

fn parse_host_port(authority: &str) -> Result<(String, String), (&'static str, String)> {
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
            String::new()
        } else if let Some(port) = rest.strip_prefix(':') {
            validate_port(port)?;
            format!(":{port}")
        } else {
            return Err(("invalid_url", "Unexpected characters after IPv6 host.".to_owned()));
        };

        return Ok((host.to_ascii_lowercase(), port));
    }

    let (host, port) = match authority.rsplit_once(':') {
        Some((host, port)) if !host.contains(':') => {
            validate_port(port)?;
            (host, format!(":{port}"))
        }
        _ => (authority, String::new()),
    };

    if host.is_empty() {
        return Err(("invalid_url", "URL host is empty.".to_owned()));
    }

    Ok((host.to_ascii_lowercase(), port))
}

fn validate_port(port: &str) -> Result<(), (&'static str, String)> {
    if port.is_empty() || !port.chars().all(|ch| ch.is_ascii_digit()) {
        return Err(("invalid_url", "URL port must be numeric.".to_owned()));
    }

    match port.parse::<u16>() {
        Ok(0) | Err(_) => Err(("invalid_url", "URL port must be between 1 and 65535.".to_owned())),
        Ok(_) => Ok(()),
    }
}

fn is_valid_hostname(host: &str) -> bool {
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

fn is_private_host(host: &str) -> bool {
    let host = host.trim_end_matches('.');

    if host.eq_ignore_ascii_case("localhost") || host.ends_with(".localhost") {
        return true;
    }

    if host == "::1" || host == "0.0.0.0" {
        return true;
    }

    if let Some(rest) = host.strip_prefix("127.") {
        return rest
            .split('.')
            .all(|part| part.parse::<u8>().is_ok());
    }

    if let Some(rest) = host.strip_prefix("10.") {
        return rest.split('.').all(|part| part.parse::<u8>().is_ok());
    }

    if let Some(rest) = host.strip_prefix("192.168.") {
        return rest.split('.').all(|part| part.parse::<u8>().is_ok());
    }

    if let Some(rest) = host.strip_prefix("169.254.") {
        return rest.split('.').all(|part| part.parse::<u8>().is_ok());
    }

    if let Some(rest) = host.strip_prefix("172.") {
        if let Some((second, tail)) = rest.split_once('.') {
            if let Ok(second) = second.parse::<u8>() {
                if (16..=31).contains(&second)
                    && tail.split('.').all(|part| part.parse::<u8>().is_ok())
                {
                    return true;
                }
            }
        }
    }

    host.starts_with("fe80:")
        || host.starts_with("fc")
        || host.starts_with("fd")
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
        let allowed = allowed.to_ascii_lowercase();
        host == allowed || host.ends_with(&format!(".{allowed}"))
    })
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

    let scheme = scheme.to_ascii_lowercase();

    if !policy
        .allowed_network_schemes
        .iter()
        .any(|allowed| allowed == &scheme)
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

    Ok(format!("{scheme}://{host}{port}{path_and_query}"))
}
