# Adds the Solana toolchain to PATH inside WSL: source scripts/env.sh
. "$HOME/.cargo/env"
export PATH="$HOME/.avm/bin:$HOME/.local/share/solana/install/active_release/bin:$PATH"
export NVM_DIR="$HOME/.nvm"; . "$NVM_DIR/nvm.sh"
