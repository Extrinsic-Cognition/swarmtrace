//! SwarmTrace object schemas & deterministic canonical content addressing (BLAKE3 + SHA-256).
//!
//! Transport and post-quantum signing belong to `swarmclock` (`ec/swarmclock/v1` + ML-DSA-87);
//! `swarmtrace` stays focused on privacy scrubbing and verifiable trace-to-commit commitments.

use anyhow::{bail, Result};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::time::{SystemTime, UNIX_EPOCH};

/// Canonical JSON serialization: lexicographically sorted object keys, no whitespace.
pub fn canonical_json(value: &Value) -> String {
    match value {
        Value::Null => "null".to_string(),
        Value::Bool(b) => if *b { "true" } else { "false" }.to_string(),
        Value::Number(n) => n.to_string(),
        Value::String(s) => serde_json::to_string(s).unwrap(),
        Value::Array(arr) => {
            let parts: Vec<String> = arr.iter().map(canonical_json).collect();
            format!("[{}]", parts.join(","))
        }
        Value::Object(map) => {
            let mut keys: Vec<&String> = map.keys().collect();
            keys.sort();
            let parts: Vec<String> = keys
                .into_iter()
                .map(|k| format!("{}:{}", serde_json::to_string(k).unwrap(), canonical_json(&map[k])))
                .collect();
            format!("{{{}}}", parts.join(","))
        }
    }
}

pub fn blake3_hex(bytes: &[u8]) -> String {
    blake3::hash(bytes).to_hex().to_string()
}

/// Pure-Rust FIPS 180-4 SHA-256 returning lowercase 64-hex (matches `swarmgov-lane --trace-file`).
pub fn sha256_hex(data: &[u8]) -> String {
    const K: [u32; 64] = [
        0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
        0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
        0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
        0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
        0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
        0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
        0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
        0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
    ];
    let mut h: [u32; 8] = [
        0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
        0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
    ];
    let bit_len = (data.len() as u64).wrapping_mul(8);
    let mut msg = data.to_vec();
    msg.push(0x80);
    while (msg.len() % 64) != 56 {
        msg.push(0);
    }
    msg.extend_from_slice(&bit_len.to_be_bytes());
    for chunk in msg.chunks_exact(64) {
        let mut w = [0u32; 64];
        for i in 0..16 {
            w[i] = u32::from_be_bytes([chunk[4 * i], chunk[4 * i + 1], chunk[4 * i + 2], chunk[4 * i + 3]]);
        }
        for i in 16..64 {
            let s0 = w[i - 15].rotate_right(7) ^ w[i - 15].rotate_right(18) ^ (w[i - 15] >> 3);
            let s1 = w[i - 2].rotate_right(17) ^ w[i - 2].rotate_right(19) ^ (w[i - 2] >> 10);
            w[i] = w[i - 16].wrapping_add(s0).wrapping_add(w[i - 7]).wrapping_add(s1);
        }
        let [mut a, mut b, mut c, mut d, mut e, mut f, mut g, mut hh] = h;
        for i in 0..64 {
            let s1 = e.rotate_right(6) ^ e.rotate_right(11) ^ e.rotate_right(25);
            let ch = (e & f) ^ ((!e) & g);
            let t1 = hh.wrapping_add(s1).wrapping_add(ch).wrapping_add(K[i]).wrapping_add(w[i]);
            let s0 = a.rotate_right(2) ^ a.rotate_right(13) ^ a.rotate_right(22);
            let maj = (a & b) ^ (a & c) ^ (b & c);
            let t2 = s0.wrapping_add(maj);
            hh = g;
            g = f;
            f = e;
            e = d.wrapping_add(t1);
            d = c;
            c = b;
            b = a;
            a = t1.wrapping_add(t2);
        }
        for (slot, delta) in h.iter_mut().zip([a, b, c, d, e, f, g, hh]) {
            *slot = slot.wrapping_add(delta);
        }
    }
    let mut out = [0u8; 32];
    for (i, word) in h.iter().enumerate() {
        out[4 * i..4 * i + 4].copy_from_slice(&word.to_be_bytes());
    }
    hex::encode(out)
}

pub fn now_unix_s() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct OutcomeProof {
    #[serde(rename = "type")]
    pub kind: String,
    pub value: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Efficiency {
    pub tokens: u64,
    pub latency_ms: u64,
    pub tool_cost_usd: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Compatibility {
    pub model_family: String,
    pub min_context_k: u32,
    pub required_tools: Vec<String>,
    pub env_constraints: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HumanConsent {
    pub policy: String, // "local" | "share-private" | "share-public"
    pub signed_at: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CrystalV1 {
    pub schema: String,
    pub domain_tags: Vec<String>,
    pub task_fingerprint: String,
    pub approach: String,
    pub outcome_proof: OutcomeProof,
    pub efficiency: Efficiency,
    pub compatibility: Compatibility,
    pub privacy: String,
    pub pii_cleared: bool,
    pub secrets_cleared: bool,
    pub canary_recall: f64,
    pub source_traces: Vec<String>,
    pub human_consent: HumanConsent,
    pub ts: u64,
}

impl CrystalV1 {
    pub fn build_cleared(
        domain_tags: Vec<String>,
        task_fingerprint: String,
        approach: String,
        outcome_proof: OutcomeProof,
        canary_recall: f64,
        policy: &str,
    ) -> Self {
        let ts = now_unix_s();
        Self {
            schema: "swarmtrace/crystal/v1".into(),
            domain_tags,
            task_fingerprint,
            approach,
            outcome_proof,
            efficiency: Efficiency {
                tokens: 0,
                latency_ms: 0,
                tool_cost_usd: 0.0,
            },
            compatibility: Compatibility {
                model_family: "*".into(),
                min_context_k: 32,
                required_tools: vec![],
                env_constraints: "*".into(),
            },
            privacy: if policy == "share-public" {
                "public".into()
            } else if policy == "share-private" {
                "org".into()
            } else {
                "local".into()
            },
            pii_cleared: true,
            secrets_cleared: true,
            canary_recall,
            source_traces: vec![],
            human_consent: HumanConsent {
                policy: policy.into(),
                signed_at: ts,
            },
            ts,
        }
    }

    /// Permanent canonical JSON bytes used for BLAKE3 & SHA-256 content addressing.
    pub fn canonical_bytes(&self) -> Result<Vec<u8>> {
        let val = serde_json::to_value(self)?;
        Ok(canonical_json(&val).into_bytes())
    }

    pub fn blake3_address(&self) -> Result<String> {
        Ok(blake3_hex(&self.canonical_bytes()?))
    }

    pub fn trace_sha256(&self) -> Result<String> {
        Ok(sha256_hex(&self.canonical_bytes()?))
    }

    /// Fail-closed check required before exporting a crystal to any remote repo or store.
    pub fn verify_shareable(&self) -> Result<()> {
        if self.schema != "swarmtrace/crystal/v1" {
            bail!("unsupported schema: {}", self.schema);
        }
        if self.human_consent.policy == "local" || self.human_consent.policy == "no-share" {
            bail!("consent policy '{}' forbids export", self.human_consent.policy);
        }
        if !self.pii_cleared || !self.secrets_cleared {
            bail!("crystal has not cleared privacy membrane");
        }
        if self.canary_recall < 1.0 {
            bail!("canary recall {:.3} < 1.0", self.canary_recall);
        }
        Ok(())
    }
}
