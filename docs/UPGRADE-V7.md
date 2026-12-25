# Program v7: upgrade and rollback

**Deployed to devnet on 2026-12-25** (slot 536947008, SHA-256 of the binary `ac9f5aaad0cdac38fa5a24c776d06db4f65af34f69cb7e19edf7ca0dd48e3f20`;
the v6 binary before it was `2960bea9c1d7cc69e8e8c8ae0a6b14e520a5c9938ad1371850a6c1f6edb68722`). The program id
`Gu1yUXDiByD1bJc32mCkzHESejatt8qFYgDcfuU3RGdu` is shared by the live site and every preview.

## What changes

1. **A hold stays.** A later audit can add a hold, never remove one. The score may still change.
2. **Sandbox entries stay in test campaigns.** `adopt_rules` stores in the campaign's marker whether the
   independent signer came from the real desk or from the sandbox registrar. A supplier or witness with a
   sandbox entry is refused (`SandboxEntry`) unless the campaign is a test campaign.
3. **The real desk's "no" stays.** Applying again keeps `registrar` and `sandbox`, and a refusal or revocation
   by the real desk leaves its key on the entry, so only the real desk can activate it again.

No account changes size and no instruction changes its arguments or named accounts. The campaign kind uses a
byte that was spare in the v6 marker.

Campaigns that adopted the rules before v7 have no kind stored. For them the program reads the independent
signer's own entry, passed as an extra account. Without it the campaign counts as a real one, so sandbox
entries are refused. The app on this branch sends that account; v6 ignores it.

## Not covered

- An entry the desk revoked under v6 and whose owner applied again **before** the upgrade has already lost its
  history. The desk can refuse it once more after the upgrade.
- Revoking an independent signer does not remove their seat in a campaign that is already running (same as v6).
- Anyone can apply again with a new wallet; the registry knows wallets, not people.

## Tests

- `bash scripts/build.sh`, then `bash scripts/test.sh --skip-build` (in WSL): the whole suite.
- `bash scripts/migration-v7.sh <v6.so>`: starts a local validator on the deployed v6 binary, opens campaigns,
  upgrades to v7, checks the same accounts, then rolls back to v6 and checks again.

## Upgrade steps (in WSL, from the repository root)

1. **Ship the app from this branch to production first.** With the old app, test campaigns opened before the
   upgrade (the six samples and existing sandbox boxes) would get `SandboxEntry` for new invoices, payouts and
   deliveries.
2. Back up what is on devnet:
   `bash scripts/backup-program.sh ../whitedon-backups/<date>-pre-v7`
   Check that `deployed.so` is there and that its SHA-256 is written down.
3. Build and test: `bash scripts/build.sh`, `bash scripts/test.sh --skip-build`,
   `bash scripts/migration-v7.sh ../whitedon-backups/<date>-pre-v7/deployed.so`
4. Check the balance: `bash scripts/wallet.sh`. The upgrade holds about 1.65 devnet SOL in a buffer while it
   runs and gives it back; about 0.01 SOL stays as rent because the program is 3,384 bytes larger.
5. **Upgrade (changes the program for the live site):** `bash scripts/deploy.sh`
6. Check: `solana program show Gu1yUXDiByD1bJc32mCkzHESejatt8qFYgDcfuU3RGdu --url devnet`, then one full sandbox
   run and one small gift on the site.

## Rollback

`solana program deploy ../whitedon-backups/<date>-pre-v7/deployed.so --program-id Gu1yUXDiByD1bJc32mCkzHESejatt8qFYgDcfuU3RGdu --url <rpc>`

Same upgrade key, no data migration. v6 reads campaigns opened under v7. If a campaign changes its settings
while v6 is back, its stored kind is cleared and it is treated like one opened before v7.
