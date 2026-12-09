//! Deterministic trace-to-commit binding (`scrub(raw_trace) -> (clean_blob, trace_sha256)`).
//!
//! Writes scrubbed `CrystalV1` blobs content-addressed by `trace_sha256` (`<store>/blobs/<sha256>.json`)
//! so `swarmgov-lane pack --trace-file` and Tangled/GitHub PR metadata share the exact same digest.

use std::fs;
use std::path::{Path, PathBuf};

use anyhow::{bail, Context, Result};
use serde::{Deserialize, Serialize};

use crate::crystal::{blake3_hex, sha256_hex, CrystalV1, OutcomeProof};
use crate::membrane::{run_privacy_membrane, GateResult};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TraceCommitBinding {
    pub schema: String,
    pub commit_sha: String,
    pub trace_sha256: String,
    pub crystal_blake3: String,
    pub withheld_count: u64,
    pub canary_recall: f64,
    pub bytes: usize,
    pub blob_rel_path: String,
}

pub fn is_valid_commit_sha(s: &str) -> bool {
    let t = s.trim();
    t.len() >= 7 && t.len() <= 64 && t.bytes().all(|b| b.is_ascii_hexdigit())
}

pub fn blob_path(store_dir: &Path, trace_sha256: &str) -> PathBuf {
    store_dir.join("blobs").join(format!("{trace_sha256}.json"))
}

/// Scrub raw trace text through the privacy membrane and return `(CrystalV1, canonical_bytes, GateResult)`.
pub fn scrub_trace(
    raw_text: &str,
    source_label: &str,
    domain_tags: Vec<String>,
    policy: &str,
    gate_mjs: &Path,
) -> Result<(CrystalV1, Vec<u8>, GateResult)> {
    let gated = run_privacy_membrane(raw_text, gate_mjs)?;
    let crystal = CrystalV1::build_cleared(
        domain_tags,
        blake3_hex(source_label.as_bytes()),
        gated.text.clone(),
        OutcomeProof {
            kind: "membrane_canary_verified".into(),
            value: format!("{}/{}", gated.canary_caught, gated.canary_seeded),
        },
        gated.canary_recall,
        policy,
    );
    crystal.verify_shareable()?;
    let bytes = crystal.canonical_bytes()?;
    Ok((crystal, bytes, gated))
}

/// Scrub raw trace text, store the content-addressed blob under `<store>/blobs/<trace_sha256>.json`,
/// and emit a deterministic `TraceCommitBinding` tying `trace_sha256` to `commit_sha`.
pub fn scrub_and_bind(
    raw_text: &str,
    source_label: &str,
    commit_sha: &str,
    domain_tags: Vec<String>,
    gate_mjs: &Path,
    store_dir: &Path,
) -> Result<TraceCommitBinding> {
    if !is_valid_commit_sha(commit_sha) {
        bail!("invalid git commit_sha '{commit_sha}' (expected 7..64 hex chars)");
    }
    let (_crystal, bytes, gated) =
        scrub_trace(raw_text, source_label, domain_tags, "share-public", gate_mjs)?;
    let trace_sha256 = sha256_hex(&bytes);
    let crystal_blake3 = blake3_hex(&bytes);
    let bpath = blob_path(store_dir, &trace_sha256);
    if let Some(parent) = bpath.parent() {
        fs::create_dir_all(parent)?;
    }
    fs::write(&bpath, &bytes)?;
    Ok(TraceCommitBinding {
        schema: "swarmtrace/commit-binding/v1".into(),
        commit_sha: commit_sha.trim().to_ascii_lowercase(),
        trace_sha256: trace_sha256.clone(),
        crystal_blake3,
        withheld_count: gated.withheld_count,
        canary_recall: gated.canary_recall,
        bytes: bytes.len(),
        blob_rel_path: format!("blobs/{trace_sha256}.json"),
    })
}

/// Fail-closed verification that the stored blob matches `trace_sha256`, `crystal_blake3`,
/// and still satisfies `CrystalV1::verify_shareable()`.
pub fn verify_binding(binding: &TraceCommitBinding, store_dir: &Path) -> Result<CrystalV1> {
    if binding.schema != "swarmtrace/commit-binding/v1" {
        bail!("unsupported binding schema '{}'", binding.schema);
    }
    if !is_valid_commit_sha(&binding.commit_sha) {
        bail!("invalid commit_sha '{}'", binding.commit_sha);
    }
    let bpath = blob_path(store_dir, &binding.trace_sha256);
    let bytes = fs::read(&bpath)
        .with_context(|| format!("missing trace blob at {}", bpath.display()))?;
    let actual_sha = sha256_hex(&bytes);
    if actual_sha != binding.trace_sha256 {
        bail!(
            "trace_sha256 mismatch: expected {}, got {}",
            binding.trace_sha256,
            actual_sha
        );
    }
    let actual_b3 = blake3_hex(&bytes);
    if actual_b3 != binding.crystal_blake3 {
        bail!(
            "crystal_blake3 mismatch: expected {}, got {}",
            binding.crystal_blake3,
            actual_b3
        );
    }
    let crystal: CrystalV1 = serde_json::from_slice(&bytes).context("invalid crystal JSON")?;
    crystal.verify_shareable()?;
    Ok(crystal)
}
