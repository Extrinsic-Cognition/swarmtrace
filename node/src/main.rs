use std::env;
use std::fs;
use std::path::PathBuf;

use anyhow::{anyhow, bail, Result};
use swarmtrace::bind::{scrub_and_bind, scrub_trace, verify_binding, TraceCommitBinding};
use swarmtrace::membrane::find_gate_script;

fn arg_val(args: &[String], flag: &str) -> Option<String> {
    args.windows(2).find(|w| w[0] == flag).map(|w| w[1].clone())
}

fn main() -> Result<()> {
    let args: Vec<String> = env::args().skip(1).collect();
    let cmd = args.first().map(String::as_str).unwrap_or("help");

    match cmd {
        "scrub" => {
            let file = args
                .get(1)
                .ok_or_else(|| anyhow!("usage: swarmtrace scrub <file> [--domain <tag>]"))?;
            let domain = arg_val(&args, "--domain").unwrap_or_else(|| "general".into());
            let raw = fs::read_to_string(file)?;
            let gate = find_gate_script()?;
            let (crystal, bytes, gated) =
                scrub_trace(&raw, file, vec![domain], "share-public", &gate)?;
            println!(
                "{}",
                serde_json::to_string_pretty(&serde_json::json!({
                    "trace_sha256": crystal.trace_sha256()?,
                    "crystal_blake3": crystal.blake3_address()?,
                    "bytes": bytes.len(),
                    "withheld_count": gated.withheld_count,
                    "canary_recall": gated.canary_recall,
                    "crystal": crystal,
                }))?
            );
        }
        "bind" => {
            let file = args.get(1).ok_or_else(|| {
                anyhow!("usage: swarmtrace bind <file> --commit <sha> --store <dir> [--domain <tag>] [--out <binding.json>]")
            })?;
            let commit = arg_val(&args, "--commit")
                .ok_or_else(|| anyhow!("missing --commit <git-sha>"))?;
            let store = PathBuf::from(
                arg_val(&args, "--store").ok_or_else(|| anyhow!("missing --store <dir>"))?,
            );
            let domain = arg_val(&args, "--domain").unwrap_or_else(|| "general".into());
            let raw = fs::read_to_string(file)?;
            let gate = find_gate_script()?;
            let binding = scrub_and_bind(&raw, file, &commit, vec![domain], &gate, &store)?;
            let json = serde_json::to_string_pretty(&binding)?;
            if let Some(out) = arg_val(&args, "--out") {
                fs::write(out, &json)?;
            }
            println!("{json}");
        }
        "verify" => {
            let binding_file = args
                .get(1)
                .ok_or_else(|| anyhow!("usage: swarmtrace verify <binding.json> --store <dir>"))?;
            let store = PathBuf::from(
                arg_val(&args, "--store").ok_or_else(|| anyhow!("missing --store <dir>"))?,
            );
            let binding: TraceCommitBinding =
                serde_json::from_slice(&fs::read(binding_file)?)?;
            let crystal = verify_binding(&binding, &store)?;
            println!(
                "{}",
                serde_json::to_string_pretty(&serde_json::json!({
                    "ok": true,
                    "commit_sha": binding.commit_sha,
                    "trace_sha256": binding.trace_sha256,
                    "crystal_blake3": binding.crystal_blake3,
                    "canary_recall": crystal.canary_recall,
                }))?
            );
        }
        "help" | "-h" | "--help" => {
            println!("swarmtrace — Privacy Membrane & Trace-to-Commit Binding CLI");
            println!("  swarmtrace scrub <file> [--domain <tag>]");
            println!("  swarmtrace bind <file> --commit <sha> --store <dir> [--domain <tag>] [--out <binding.json>]");
            println!("  swarmtrace verify <binding.json> --store <dir>");
        }
        other => bail!("unknown command '{other}' (run `swarmtrace help`)"),
    }
    Ok(())
}
