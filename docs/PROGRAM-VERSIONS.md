# Program versions and addresses

The app talks to one program, set in `app/lib/chain-config.json` (`programId`). That is the same id as
`declare_id!` in `programs/whitedon/src/lib.rs` and as `Anchor.toml`; a unit test
(`app/tests/program-id.test.mts`) fails if they differ. A preview can point at a test deployment with
`NEXT_PUBLIC_PROGRAM_ID`; the app then replaces the IDL's address with that one at runtime.

`app/lib/idl/whitedon.json` is the interface of the code in this branch, exactly as `anchor build` wrote it.

| Address (devnet) | Runs | Used by | Notes |
| --- | --- | --- | --- |
| `Gu1yUXDiByD1bJc32mCkzHESejatt8qFYgDcfuU3RGdu` | **v7** (since 2026-12-25, binary SHA-256 `ac9f5aaa…3f20`) | the live site (main) | must not be upgraded without Mali's own approval |
| `4Tdr913yzFNB2XS9vbdLEVqGttYYgNwQHhbePNqhPxDX` | **v9.1** (since 2026-12-27, slot 537691494, binary SHA-256 `140735fd…c1a5e0`; v9 backup in `whitedon-backups/2026-12-27-4Tdr-pre-v9.1`, v8 in `…-pre-v9`) | the `zakat-fixes` test links | a separate test program; v9.1 = no asnaf tag once an invoice has an approval (`TagAfterApproval` 6041) |

## v9 is not deployed

The code on `zakat-fixes` needs v9: approvals are records per signer, `execute` checks them, closing and
refunds read the zakat ledger, receipts carry the asnaf tag. Against v7 or v8 those calls fail. The 45
Anchor tests run on a local validator; passing them is not a deployment.

To test it on devnet, one of these is needed (each needs Mali's approval, and devnet SOL for the deploy):

1. Upgrade the test program `4Tdr…` to v9 and set `NEXT_PUBLIC_PROGRAM_ID=4Tdr…` on a preview, or
2. Upgrade `Gu1y…` in place (the earlier go-live plan, on hold), after a backup of the v7 binary.

App and program have to change together: the v9 client passes accounts that v7 does not know
(approval records, the signer log after a rotation, the ledger on close and refunds, the tag on receipts).

## Earlier versions

v1 to v6 ran at `Gu1y…` before v7; their changes are described in `docs/PROGRAM.md` and `docs/UPGRADE-V7.md`.
