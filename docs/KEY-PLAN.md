# Who holds which key, and the plan to split them

Status 2026-12-27: **a plan only. No key, authority or setting has been changed.**

## Today (devnet)

| Role | Address | Who holds it | What it can do |
| --- | --- | --- | --- |
| Program upgrade authority (live `Gu1y…` and test `4Tdr…`) | `4X2L97kVPYt2kdfrMhZEjQFkFwCFsNiASZfAyom3BvYA` | one person (the WSL default keypair on the developer's PC) | replace the program's code: every rule (zakat ledger, asnaf tags, approvals, refunds) |
| Verification desk (Config admin) | `3N3bxYx8GFfVL1wzyS8BKXmbYbHRebiCSASiJgDs91tR` | the same person (`.keys/desk.json`) | verify or revoke independent signers, suppliers and delivery witnesses |
| AI Auditor | `FFJ4yWhrkjhzKfEco1ZjYDMky4bCh82KCBLwEumjcAqA` | the server (Vercel env) | score invoices and hold them; cannot pay |
| WhiteDon org key, sample signers, sandbox desk | `.keys/*.json` | the same person / the server | run the sample campaigns and the sandbox |

So one person can change the rules and also decide who counts as independent. Nobody outside has
reviewed the program. That is acceptable for a devnet demo with test money; it is not acceptable for real zakat.

## Plan (in this order, each step needs Mali's own go-ahead)

1. **Upgrade authority to a multisig.** Create a Squads multisig (for example 2 of 3: Mali, a technical
   co-maintainer, and an outside party such as the partner charity's IT lead), test it first on `4Tdr…`
   with `solana program set-upgrade-authority 4Tdr… --new-upgrade-authority <squads vault>`, run one
   upgrade through it, then do the same for the live program. Keep the old key offline as a backup until
   the multisig has done one upgrade on mainnet-beta.
2. **Separate the desk from the developer.** Move the Config admin (desk) to its own multisig whose members
   are not the upgrade-authority members (for example the partner charity and an accountant). The program
   already has `set_desk`, so this is one transaction, not a code change.
3. **Publish what is running.** Verifiable build (`solana-verify`) for each deployed version, with the
   binary hash in `docs/PROGRAM-VERSIONS.md`, so anyone can check the code on chain matches this repo.
4. **External audit before mainnet.** A Solana security audit of the program (zakat ledger, approvals per
   signer, refunds, receipt codes), and fix its findings before any real money.
5. **Time lock for upgrades.** Once on the multisig, announce every upgrade in advance (Squads time lock or
   a published notice period), so donors and charities see a rule change before it applies.
6. **Freeze when stable.** After the audit and a pilot period, consider making the program immutable or
   raising the multisig threshold.

## Not decided here

Who the multisig members are, the threshold, the audit firm and the budget: these are Mali's decisions.
