# Where the v9 test setup stopped (2026-12-27, 04:52 local)

Nothing was deployed. No buffer account was created. The live program (Gu1y…) and production are untouched.

Done:
- Backup of the current test program 4Tdr… (v8): `C:\Users\guner\whitedon-backups\2026-12-27-4Tdr-pre-v9\deployed-v8.so`
  (SHA-256 `8299af2c…6cc3e72`).
- v9 built for the test address in WSL `~/wd-zakat/build` (same lib.rs as this branch, only `declare_id!` set to 4Tdr…):
  `target/deploy/whitedon.so`, 758,592 bytes, SHA-256 `7e66cc44…795cc3`.

Blocker:
- Deploy wallet 4X2L97kVPYt2kdfrMhZEjQFkFwCFsNiASZfAyom3BvYA has 2.08 devnet SOL. The upgrade needs about 5.6
  (a buffer the size of the binary, returned afterwards, plus about 0.31 to extend the program from 714,560 bytes).
  `solana airdrop` is rate-limited. Top up at faucet.solana.com to that address.
- Mali's own go-ahead in a message for the 4Tdr upgrade (a card copy is not counted as one).

Next steps:
1. `solana program extend 4Tdr… 44032` then `solana program deploy target/deploy/whitedon.so --program-id ~/wd-zakat/program-keypair.json`
   (from `~/wd-zakat/build`); close leftover buffers if it fails (`solana program close --buffers`).
2. Check the deployed IDL against `app/lib/idl/whitedon.json` (only the address differs).
3. Vercel PREVIEW of zakat-fixes with `NEXT_PUBLIC_PROGRAM_ID=4Tdr913yzFNB2XS9vbdLEVqGttYYgNwQHhbePNqhPxDX` (CLI, no git push, no production alias).
4. Full run on the preview: zakat wallet with a connected devnet wallet, a charity's own zakat invoice (ledger + asnaf tag),
   approvals → payout → delivery → recipient, `/org/zakat`, statement PDF.
