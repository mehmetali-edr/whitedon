#!/usr/bin/env bash
# Run program tests on a local validator inside WSL: bash scripts/test.sh [--skip-build]
cd "$(dirname "$0")/.."
source <(tr -d '\r' < scripts/env.sh)
nvm use 22 >/dev/null
anchor test --validator legacy "$@"
