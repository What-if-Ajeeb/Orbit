use super::*;
use serde::{Deserialize, Serialize};
use std::borrow::Cow;
use std::time::Instant;

const MAX_SEGMENT_BYTES: usize = 255;

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct PathParams {
    path: String,
    #[serde(default)]
    plugin_id: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct PathReport {
    ok: bool,
    normalized_path: Option<String>,
    errors: Vec<String>,
    policy_version: u32,
    audit: AuditRecord,
}

pub(crate) fn validate_path_report(params: &PathParams, policy: &Policy) -> PathReport {
    let started = Instant::now();
    let result = validate_path_value(&params.path, policy);
    let (ok, normalized_path, errors) = match result {
        Ok(path) => (true, Some(path), Vec::new()),
        Err((code, message)) => (false, None, vec![format!("{code}: {message}")]),
    };
    let reason_code = if ok { "valid_path" } else { "invalid_path" };

    PathReport {
        ok,
        normalized_path,
        errors,
        policy_version: policy.version,
        audit: audit_record(
            params.plugin_id.as_deref().unwrap_or(""),
            "path.validate",
            if ok { "allow" } else { "deny" },
            reason_code,
            Some("files.read"),
            Some(&params.path),
            0,
            started,
            policy,
        ),
    }
}

fn hex_digit(byte: u8) -> Option<u8> {
    match byte {
        b'0'..=b'9' => Some(byte - b'0'),
        b'a'..=b'f' => Some(byte - b'a' + 10),
        b'A'..=b'F' => Some(byte - b'A' + 10),
        _ => None,
    }
}

fn decode_percent(value: &str) -> Result<Cow<'_, str>, (&'static str, String)> {
    // No escapes means the decoded form is byte-for-byte the input: borrow it
    // instead of copying through a Vec and a String.
    if !value.contains('%') {
        return Ok(Cow::Borrowed(value));
    }

    let bytes = value.as_bytes();
    let mut output = Vec::with_capacity(bytes.len());
    let mut index = 0;

    while index < bytes.len() {
        if bytes[index] == b'%' {
            if index + 2 >= bytes.len() {
                return Err((
                    "invalid_encoding",
                    "Path contains an incomplete percent escape.".to_owned(),
                ));
            }

            // Decode from bytes: the two bytes after '%' may be part of a
            // multi-byte UTF-8 character, so slicing the str would panic.
            let decoded = match (hex_digit(bytes[index + 1]), hex_digit(bytes[index + 2])) {
                (Some(high), Some(low)) => (high << 4) | low,
                _ => {
                    return Err((
                        "invalid_encoding",
                        "Path contains an invalid percent escape.".to_owned(),
                    ));
                }
            };

            if decoded == b'/' || decoded == b'\\' {
                return Err((
                    "encoded_traversal",
                    "Percent-encoded path separators are not allowed.".to_owned(),
                ));
            }

            output.push(decoded);
            index += 3;
        } else {
            output.push(bytes[index]);
            index += 1;
        }
    }

    String::from_utf8(output)
        .map(Cow::Owned)
        .map_err(|_| {
            (
                "invalid_encoding",
                "Path must be valid UTF-8 after percent decoding.".to_owned(),
            )
        })
}

pub(crate) fn validate_path_value(path: &str, policy: &Policy) -> Result<String, (&'static str, String)> {
    if path.is_empty() {
        return Err(("invalid_path", "Path must not be empty.".to_owned()));
    }

    if path.len() > policy.max_path_bytes {
        return Err((
            "path_too_long",
            format!(
                "Path is {} bytes; limit is {}.",
                path.len(),
                policy.max_path_bytes
            ),
        ));
    }

    if path.contains('\0') {
        return Err(("invalid_path", "Path must not contain NUL bytes.".to_owned()));
    }

    if path.contains('\\') {
        return Err((
            "invalid_path",
            "Path must use forward slashes only.".to_owned(),
        ));
    }

    if path.starts_with('/') || path.starts_with('~') {
        return Err((
            "absolute_path",
            "Path must be relative to the sandbox root.".to_owned(),
        ));
    }

    if path
        .as_bytes()
        .get(1)
        .is_some_and(|byte| *byte == b':')
        && path
            .as_bytes()
            .first()
            .is_some_and(|byte| byte.is_ascii_alphabetic())
    {
        return Err((
            "absolute_path",
            "Drive-letter paths are not allowed.".to_owned(),
        ));
    }

    let decoded = decode_percent(path)?;

    if decoded.contains('\0') {
        return Err(("invalid_path", "Path must not contain NUL bytes.".to_owned()));
    }

    // Build the normalized path in place instead of collecting segments and
    // joining them into a second String.
    let mut normalized = String::with_capacity(decoded.len());

    for segment in decoded.split('/') {
        if segment.is_empty() || segment == "." {
            continue;
        }

        if segment == ".." {
            return Err((
                "path_traversal",
                "Path traversal segments are not allowed.".to_owned(),
            ));
        }

        if segment.len() > MAX_SEGMENT_BYTES {
            return Err((
                "path_too_long",
                format!("Path segment exceeds {MAX_SEGMENT_BYTES} bytes."),
            ));
        }

        if segment.contains(':') {
            return Err((
                "invalid_path",
                "Path segments must not contain a colon.".to_owned(),
            ));
        }

        if segment.chars().any(char::is_control) {
            return Err((
                "invalid_path",
                "Path segments must not contain control characters.".to_owned(),
            ));
        }

        if !normalized.is_empty() {
            normalized.push('/');
        }
        normalized.push_str(segment);
    }

    if normalized.is_empty() {
        return Err(("invalid_path", "Path must name a resource.".to_owned()));
    }

    Ok(normalized)
}
