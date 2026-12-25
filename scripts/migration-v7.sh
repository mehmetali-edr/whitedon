#!/usr/bin/env bash
# Local rehearsal of the v6 -> v7 upgrade inside WSL: bash scripts/migration-v7.sh <v6.so>
# Uses its own validator (ports 18899+) and a throwaway key. Never touches devnet.
cd "$(dirname "$0")/.."
source <(tr -d '\r' < scripts/env.sh)
nvm use 22 >/dev/null
V6=$(realpath "$1")
D=$(mktemp -d)
solana-keygen new --no-bip39-passphrase -s -o "$D/id.json" >/dev/null
solana-test-validator --ledger "$D/ledger" --rpc-port 18899 --faucet-port 19900 --gossip-port 18001 --dynamic-port-range 18100-18140 --quiet \
  --upgradeable-program Gu1yUXDiByD1bJc32mCkzHESejatt8qFYgDcfuU3RGdu "$V6" "$(solana address -k "$D/id.json")" >"$D/log" 2>&1 &
PID=$!
trap 'kill $PID 2>/dev/null; wait $PID 2>/dev/null; rm -rf "$D"' EXIT
sleep 5
node scripts/migration-v7.mjs http://127.0.0.1:18899 "$D/id.json" "$V6" target/deploy/whitedon.so
