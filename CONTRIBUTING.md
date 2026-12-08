# Contributing to SwarmTrace

Thank you for contributing to `swarmtrace`.

## Prerequisites

- Node.js 20+ (zero npm dependencies for `membrane/`)
- Rust (stable toolchain for `node/`)

## Running Tests

```bash
node --test membrane/swarmtrace-sanitize.test.mjs membrane/swarmtrace-offer/offer.test.mjs
cargo test --offline --manifest-path node/Cargo.toml
```

## Security & Privacy

Never commit private keys, seeds, credentials, `.env` files, or personal machine paths. All pull requests must pass CI and `secrets-scan`.
