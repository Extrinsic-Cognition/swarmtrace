//! End-to-end proof for `swarmtrace`:
//! 1. Privacy membrane redacts secrets/private LAN IPs and passes 100% 22-kind canary recall.
//! 2. `scrub_and_bind` writes a deterministic content-addressed blob (`trace_sha256` + `crystal_blake3`)
//!    bound to a Git commit SHA.
//! 3. `verify_binding` accepts authentic blobs and refuses tampered bytes.
//! 4. CLI `bind` + `verify` smoke test end-to-end.

use std::fs;
use std::process::Command;

use swarmtrace::bind::{blob_path, scrub_and_bind, verify_binding};
use swarmtrace::crystal::{sha256_hex, CrystalV1, OutcomeProof};
use swarmtrace::membrane::find_gate_script;
use swarmtrace::ratio::{PeerTier, RatioTable};

#[test]
fn membrane_scrub_binds_trace_sha256_to_commit_and_rejects_tampering() {
    let root = std::env::temp_dir().join(format!("swarmtrace-bind-{}", std::process::id()));
    let _ = fs::remove_dir_all(&root);
    let store = root.join("store");
    fs::create_dir_all(&store).unwrap();

    let gate = find_gate_script().expect("membrane/swarmtrace-offer/gate.mjs must exist");
    let synthetic_token = concat!("sk_", "live_", "51FakeDemoKeyForMembrane1234567890");
    let raw_trace = format!(
        "Fixed QUIC stream framing bug in wire.rs.\nRan cargo test --offline: 18/18 passed.\nLeaked token test: {synthetic_token}\nPrivate host test: 192.168.1.20\n"
    );

    let binding = scrub_and_bind(
        &raw_trace,
        "fix-wire.log",
        "deadbeef1234567",
        vec!["rust".into(), "networking".into()],
        &gate,
        &store,
    )
    .expect("membrane scrub + bind must succeed");

    assert_eq!(binding.commit_sha, "deadbeef1234567");
    assert_eq!(binding.trace_sha256.len(), 64);
    assert_eq!(binding.crystal_blake3.len(), 64);
    assert_eq!(binding.canary_recall, 1.0);
    assert!(binding.withheld_count >= 1, "must redact synthetic secret/IP");

    let verified = verify_binding(&binding, &store).expect("authentic binding must verify");
    assert!(!verified.approach.contains(synthetic_token));
    assert!(!verified.approach.contains("192.168.1.20"));
    assert_eq!(verified.trace_sha256().unwrap(), binding.trace_sha256);

    // Tampered blob bytes must fail closed
    let bpath = blob_path(&store, &binding.trace_sha256);
    let orig = fs::read(&bpath).unwrap();
    let mut tampered = orig.clone();
    tampered[0] ^= 0x20;
    fs::write(&bpath, &tampered).unwrap();
    assert!(verify_binding(&binding, &store).is_err());
    fs::write(&bpath, &orig).unwrap();

    // Local-only consent policy must refuse export
    let local = CrystalV1::build_cleared(
        vec!["private".into()],
        "fp".into(),
        "local only".into(),
        OutcomeProof {
            kind: "test".into(),
            value: "1/1".into(),
        },
        1.0,
        "local",
    );
    assert!(local.verify_shareable().is_err());

    // SHA-256 test vector check ("abc")
    assert_eq!(
        sha256_hex(b"abc"),
        "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
    );

    // Ratio table check
    let mut ratios = RatioTable::default();
    for _ in 0..6 {
        ratios.record_served_to_peer("leech", 10_000);
    }
    assert_eq!(ratios.tier_of("leech"), PeerTier::Blocked);
    assert!(!ratios.can_download("leech"));

    // CLI bind + verify roundtrip
    let trace_file = root.join("raw.txt");
    let binding_file = root.join("binding.json");
    fs::write(&trace_file, &raw_trace).unwrap();
    let bin = env!("CARGO_BIN_EXE_swarmtrace");
    let out = Command::new(bin)
        .args([
            "bind",
            trace_file.to_str().unwrap(),
            "--commit",
            "abcdef1234567",
            "--store",
            store.to_str().unwrap(),
            "--out",
            binding_file.to_str().unwrap(),
        ])
        .output()
        .unwrap();
    assert!(out.status.success(), "bind stderr: {}", String::from_utf8_lossy(&out.stderr));

    let vout = Command::new(bin)
        .args([
            "verify",
            binding_file.to_str().unwrap(),
            "--store",
            store.to_str().unwrap(),
        ])
        .output()
        .unwrap();
    assert!(vout.status.success(), "verify stderr: {}", String::from_utf8_lossy(&vout.stderr));
    let vjson: serde_json::Value = serde_json::from_slice(&vout.stdout).unwrap();
    assert_eq!(vjson["ok"], true);
    assert_eq!(vjson["commit_sha"], "abcdef1234567");

    let _ = fs::remove_dir_all(&root);
}
