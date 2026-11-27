#!/usr/bin/env bash
# Shows the deploy wallet balance; `bash scripts/wallet.sh airdrop` also requests 2 devnet SOL.
cd "$(dirname "$0")/.."
source <(tr -d '\r' < scripts/env.sh)
RPC=$(tr -d '\r' < app/.env.local 2>/dev/null | sed -n 's/^NEXT_PUBLIC_WHITEDON_RPC=//p')
RPC=${RPC:-https://api.devnet.solana.com}
solana address
[ "$1" = "airdrop" ] && solana airdrop 2 --url "$RPC" 2>&1 | grep -v api-key | tail -1
solana balance --url "$RPC" 2>&1 | grep -v api-key
