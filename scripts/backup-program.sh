#!/usr/bin/env bash
# Dump the deployed program binary before an upgrade: bash scripts/backup-program.sh <dir>
cd "$(dirname "$0")/.."
source <(tr -d '\r' < scripts/env.sh)
RPC=$(tr -d '\r' < app/.env.local 2>/dev/null | sed -n 's/^NEXT_PUBLIC_WHITEDON_RPC=//p')
RPC=${RPC:-https://api.devnet.solana.com}
OUT=${1:-../whitedon-backups/latest}
mkdir -p "$OUT"
solana program dump Gu1yUXDiByD1bJc32mCkzHESejatt8qFYgDcfuU3RGdu "$OUT/deployed.so" --url "$RPC" 2>&1 | grep -v api-key
solana program show Gu1yUXDiByD1bJc32mCkzHESejatt8qFYgDcfuU3RGdu --url "$RPC" 2>&1 | grep -v api-key
solana balance --url "$RPC" 2>&1 | grep -v api-key
