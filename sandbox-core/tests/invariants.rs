//! Source-level guards for the sandbox core.
//!
//! The crate is deliberately data-only: it must never gain a process,
//! filesystem or network API, and the JNI boundary must keep its panic guard
//! and exported entry point. These guards read the real sources so a future
//! dependency or `unsafe` block cannot quietly widen that surface.

use std::fs;
use std::path::{Path, PathBuf};

/// APIs that would give the core direct access to the host. The core only
/// computes decisions; the Kotlin process performs bounded platform work.
const FORBIDDEN_TOKENS: [&str; 9] = [
    "std::process",
    "Command::",
    "std::fs",
    "File::",
    "TcpStream",
    "std::net",
    "reqwest",
    "spawn(",
    "eval(",
];

fn source_files() -> Vec<(PathBuf, String)> {
    let directory = Path::new(env!("CARGO_MANIFEST_DIR")).join("src");
    let mut paths: Vec<PathBuf> = fs::read_dir(&directory)
        .expect("sandbox core src directory is readable")
        .map(|entry| entry.expect("directory entry is readable").path())
        .filter(|path| path.extension().is_some_and(|extension| extension == "rs"))
        .collect();
    paths.sort();
    assert!(!paths.is_empty(), "no Rust sources found in {directory:?}");

    paths
        .into_iter()
        .map(|path| {
            let source = fs::read_to_string(&path).expect("sandbox core source is readable");
            (path, source)
        })
        .collect()
}

#[test]
fn core_sources_never_touch_process_filesystem_or_network_apis() {
    for (path, source) in source_files() {
        for token in FORBIDDEN_TOKENS {
            assert!(
                !source.contains(token),
                "{} must not contain {token:?}: the sandbox core is data-only",
                path.display()
            );
        }
    }
}

#[test]
fn ffi_boundary_keeps_panic_guard_and_no_mangle_entry() {
    let ffi = Path::new(env!("CARGO_MANIFEST_DIR")).join("src/ffi.rs");
    let source = fs::read_to_string(&ffi).expect("ffi.rs is readable");

    assert!(
        source.contains("catch_unwind"),
        "the JNI boundary must keep its panic guard"
    );
    assert!(
        source.contains("#[unsafe(no_mangle)]") || source.contains("#[no_mangle]"),
        "the JNI entry point must stay exported with no_mangle"
    );
}
