#!/usr/bin/env bash
# Deploy (or upgrade) the program to devnet inside WSL: bash scripts/deploy.sh
# Uses NEXT_PUBLIC_WHITEDON_RPC from app/.env.local when present (e.g. Helius).
cd "$(dirname "$0")/.."
source <(tr -d '\r' < scripts/env.sh)
RPC=$(tr -d '\r' < app/.env.local 2>/dev/null | sed -n 's/^NEXT_PUBLIC_WHITEDON_RPC=//p')
RPC=${RPC:-https://api.devnet.solana.com}
pkill -f "solana program deploy" 2>/dev/null
solana program close --buffers --url "$RPC" >/dev/null 2>&1
solana program deploy target/deploy/whitedon.so \
  --program-id target/deploy/whitedon-keypair.json \
  --url "$RPC" --with-compute-unit-price 20000 --max-sign-attempts 60 2>&1 | grep -v api-key | tail -3
solana balance --url "$RPC" 2>&1 | grep -v api-key
