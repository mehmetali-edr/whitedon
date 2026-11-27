#!/usr/bin/env bash
# Build the program inside WSL: bash scripts/build.sh
cd "$(dirname "$0")/.."
source <(tr -d '\r' < scripts/env.sh)
nvm use 22 >/dev/null
[ -f target/deploy/whitedon-keypair.json ] || { mkdir -p target/deploy; solana-keygen new --no-bip39-passphrase -s -o target/deploy/whitedon-keypair.json >/dev/null; }
anchor keys sync
anchor build "$@"
