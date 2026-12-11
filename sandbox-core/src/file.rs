//! Operation-specific policy for the mediated file tools.
//!
//! This layer only reads envelope data and decides what an approval must be
//! bound to. It never opens, lists or searches a file: the Kotlin host performs
//! the bounded platform operation after the Rust core returns `allow`.

use super::*;

/// Longest accepted `file.search` query, counted in Unicode scalar values.
pub(crate) const DEFAULT_MAX_FILE_SEARCH_QUERY_CHARS: usize = 200;
/// Deepest directory walk a `file.list` may request.
pub(crate) const DEFAULT_MAX_FILE_LIST_DEPTH: u32 = 8;
/// Most entries a `file.search` may request.
pub(crate) const DEFAULT_MAX_FILE_SEARCH_RESULTS: u32 = 100;

/// What a validated file operation contributes to authorization.
#[derive(Debug)]
pub(crate) struct FileOperationPlan {
    /// Exact resource an approval must cover. Read-only operations bind the
    /// normalized path; a write binds `<normalizedPath>#<contentHash>` so a
    /// grant for one payload cannot authorize another.
    pub(crate) approval_resource: String,
    /// UTF-8 bytes a write would store, reported in the audit record.
    pub(crate) content_bytes: usize,
}

/// A SHA-256 digest as the trusted host formats it: exactly 64 lowercase hex
/// characters. The core never hashes content itself; it only checks the shape
/// of the value the host computed.
pub(crate) fn is_valid_content_hash(hash: &str) -> bool {
    hash.len() == 64
        && hash
            .bytes()
            .all(|byte| matches!(byte, b'0'..=b'9' | b'a'..=b'f'))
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

fn plan_write(
    resource: &ResourceRequest,
    normalized_path: &str,
    policy: &Policy,
) -> Result<FileOperationPlan, (&'static str, String)> {
    reject_field(&resource.query, "file.write", "query")?;
    reject_field(&resource.max_results, "file.write", "maxResults")?;
    reject_field(&resource.max_depth, "file.write", "maxDepth")?;

    let Some(content) = resource.content.as_deref() else {
        return Err((
            "file_content_required",
            "file.write requires the UTF-8 content to write.".to_owned(),
        ));
    };
    let Some(content_hash) = resource.content_hash.as_deref() else {
        return Err((
            "file_content_hash_required",
            "file.write requires the host-computed contentHash.".to_owned(),
        ));
    };

    if !is_valid_content_hash(content_hash) {
        return Err((
            "file_content_hash_invalid",
            "contentHash must be 64 lowercase hex characters.".to_owned(),
        ));
    }

    if content.len() > policy.max_file_bytes {
        return Err((
            "file_content_too_large",
            format!(
                "Content is {} bytes; the limit is {}.",
                content.len(),
                policy.max_file_bytes
            ),
        ));
    }

    Ok(FileOperationPlan {
        approval_resource: format!("{normalized_path}#{content_hash}"),
        content_bytes: content.len(),
    })
}

fn plan_list(
    resource: &ResourceRequest,
    normalized_path: &str,
    policy: &Policy,
) -> Result<FileOperationPlan, (&'static str, String)> {
    reject_field(&resource.content, "file.list", "content")?;
    reject_field(&resource.content_hash, "file.list", "contentHash")?;
    reject_field(&resource.query, "file.list", "query")?;
    reject_field(&resource.max_results, "file.list", "maxResults")?;

    let max_depth = resource.max_depth.unwrap_or(policy.max_file_list_depth);

    if max_depth == 0 || max_depth > policy.max_file_list_depth {
        return Err((
            "file_max_depth_invalid",
            format!(
                "maxDepth must be between 1 and {}.",
                policy.max_file_list_depth
            ),
        ));
    }

    Ok(read_only_plan(normalized_path))
}

fn plan_search(
    resource: &ResourceRequest,
    normalized_path: &str,
    policy: &Policy,
) -> Result<FileOperationPlan, (&'static str, String)> {
    reject_field(&resource.content, "file.search", "content")?;
    reject_field(&resource.content_hash, "file.search", "contentHash")?;
    reject_field(&resource.max_depth, "file.search", "maxDepth")?;

    let Some(query) = resource.query.as_deref() else {
        return Err((
            "file_query_required",
            "file.search requires a text query.".to_owned(),
        ));
    };

    if query.is_empty() {
        return Err((
            "file_query_invalid",
            "The search query must not be empty.".to_owned(),
        ));
    }

    let query_chars = query.chars().count();

    if query_chars > policy.max_file_search_query_chars {
        return Err((
            "file_query_too_long",
            format!(
                "The search query is {query_chars} characters; the limit is {}.",
                policy.max_file_search_query_chars
            ),
        ));
    }

    let max_results = resource
        .max_results
        .unwrap_or(policy.max_file_search_results);

    if max_results == 0 || max_results > policy.max_file_search_results {
        return Err((
            "file_max_results_invalid",
            format!(
                "maxResults must be between 1 and {}.",
                policy.max_file_search_results
            ),
        ));
    }

    Ok(read_only_plan(normalized_path))
}

fn plan_read_only(
    operation: &str,
    resource: &ResourceRequest,
    normalized_path: &str,
) -> Result<FileOperationPlan, (&'static str, String)> {
    reject_field(&resource.content, operation, "content")?;
    reject_field(&resource.content_hash, operation, "contentHash")?;
    reject_field(&resource.query, operation, "query")?;
    reject_field(&resource.max_results, operation, "maxResults")?;
    reject_field(&resource.max_depth, operation, "maxDepth")?;
    Ok(read_only_plan(normalized_path))
}

fn read_only_plan(normalized_path: &str) -> FileOperationPlan {
    FileOperationPlan {
        approval_resource: normalized_path.to_owned(),
        content_bytes: 0,
    }
}

/// Validates the operation-specific fields of one file request and returns
/// what the approval must be bound to. `normalized_path` must already have
/// passed [`validate_path_value`](crate::path::validate_path_value).
pub(crate) fn plan_file_operation(
    operation: &str,
    resource: &ResourceRequest,
    normalized_path: &str,
    policy: &Policy,
) -> Result<FileOperationPlan, (&'static str, String)> {
    reject_field(&resource.method, operation, "method")?;
    reject_field(&resource.body_hash, operation, "bodyHash")?;
    reject_field(&resource.resolved_addresses, operation, "resolvedAddresses")?;
    reject_field(&resource.hop, operation, "hop")?;

    match operation {
        "file.write" => plan_write(resource, normalized_path, policy),
        "file.list" => plan_list(resource, normalized_path, policy),
        "file.search" => plan_search(resource, normalized_path, policy),
        "file.read" | "file.stat" | "file.delete" => {
            plan_read_only(operation, resource, normalized_path)
        }
        _ => Err((
            "unsupported_operation",
            format!("Unsupported sandbox operation: {operation}"),
        )),
    }
}

/// Normalizes the resource an approval is bound to. A write grant must name
/// `<path>#<contentHash>`; every other file operation keeps the plain path.
pub(crate) fn normalize_file_approval_resource(
    operation: &str,
    resource: &str,
    policy: &Policy,
) -> Result<String, (&'static str, String)> {
    if operation != "file.write" {
        return validate_path_value(resource, policy);
    }

    let Some((path, content_hash)) = resource.rsplit_once('#') else {
        return Err((
            "approval_resource_invalid",
            "A write approval must be bound to <path>#<contentHash>.".to_owned(),
        ));
    };

    if !is_valid_content_hash(content_hash) {
        return Err((
            "approval_resource_invalid",
            "Approval evidence is bound to an invalid content hash.".to_owned(),
        ));
    }

    let normalized = validate_path_value(path, policy)?;
    Ok(format!("{normalized}#{content_hash}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn write_resource(content: &str) -> ResourceRequest {
        ResourceRequest {
            path: Some("orbit/notes/today.txt".to_owned()),
            content: Some(content.to_owned()),
            content_hash: Some("a".repeat(64)),
            ..ResourceRequest::default()
        }
    }

    #[test]
    fn write_content_over_max_file_bytes_is_denied() {
        let mut policy = default_policy();
        policy.max_file_bytes = 4;

        let denial = plan_file_operation(
            "file.write",
            &write_resource("hello"),
            "orbit/notes/today.txt",
            &policy,
        )
        .expect_err("oversized content must be denied");

        assert_eq!(denial.0, "file_content_too_large");
    }

    #[test]
    fn write_content_at_max_file_bytes_is_allowed() {
        let mut policy = default_policy();
        policy.max_file_bytes = 5;

        let plan = plan_file_operation(
            "file.write",
            &write_resource("hello"),
            "orbit/notes/today.txt",
            &policy,
        )
        .expect("content at the limit is allowed");

        assert_eq!(plan.content_bytes, 5);
        assert_eq!(
            plan.approval_resource,
            format!("orbit/notes/today.txt#{}", "a".repeat(64))
        );
    }

    #[test]
    fn write_approval_resource_normalizes_the_path_and_keeps_the_hash() {
        let hash = "a".repeat(64);
        let normalized = normalize_file_approval_resource(
            "file.write",
            &format!("./orbit//notes/./today.txt#{hash}"),
            &default_policy(),
        )
        .expect("a normalized write resource is valid");

        assert_eq!(normalized, format!("orbit/notes/today.txt#{hash}"));
    }

    #[test]
    fn write_approval_resource_without_a_hash_is_rejected() {
        let denial = normalize_file_approval_resource(
            "file.write",
            "orbit/notes/today.txt",
            &default_policy(),
        )
        .expect_err("a write grant without a hash is invalid");

        assert_eq!(denial.0, "approval_resource_invalid");
    }
}
