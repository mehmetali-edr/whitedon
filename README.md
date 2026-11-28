![WhiteDon](docs/banner.png)

# WhiteDon

**Give once. See exactly where every dollar went.** Kindness deserves proof, not promises.

WhiteDon is a donation platform on Solana where donors can follow every dollar to the invoice it paid. Donations wait in a vault owned by the program. Money only reaches a supplier through an invoice that an **AI Auditor** has reviewed and **independent signers** have approved. Any single signer can veto. Everything, from each receipt to each audit verdict and signature, is on chain and readable by anyone.

**Live demo: [whitedon.vercel.app](https://whitedon.vercel.app)** (Solana devnet; set Phantom to devnet and use "Get 500 test dollars").

Built for the Dev3pack Global Hackathon (Solana Foundation), November 2026. Runs on **Solana devnet**.

**Demo video: [youtube.com/watch?v=BFYgi0y2Py4](https://www.youtube.com/watch?v=BFYgi0y2Py4)** (narrated, under 3 minutes) walks through the whole site, and **Demo mode** on the site replays the full story as six real devnet transactions.

![Home](docs/screenshots/v2-home.jpg)

## Why it matters

After a disaster people give fast and then lose sight of the money. Reports arrive months later as PDFs, and an inflated invoice is caught only by luck. WhiteDon makes the spending side checkable, not just the giving side.

## How the money moves

1. **Donate.** A donor gives with Phantom. Test dollars (tUSD, 6 decimals) move into the campaign vault, a token account owned by the program. A `Donation` receipt account is written for every gift.
2. **Invoice.** The organiser submits a supplier invoice. Its account address is derived from the invoice file hash, so the same invoice can never be submitted twice.
3. **Audit.** The AI Auditor prices the invoice against fair-market ranges and writes a 0–100 risk score on chain with its own key. A risky invoice is **held**: it then needs **all 3** signers instead of 2 of 3. The Auditor key can never approve or move money.
4. **Decide.** Signers (field coordinator, independent accountant, community representative) approve or veto. One veto ends the invoice and the money stays in the vault.
5. **Pay.** When the rules are met, the program pays the supplier from the vault, in the same transaction as the last approval.
6. **Trace.** Each donor sees which invoices their gift paid, who approved them, and what was stopped.

![Veto stamp](docs/screenshots/v2-veto-stamp.jpg)

## Features

| Area | What it does |
| --- | --- |
| Campaigns | Six causes (disaster relief, library and education, mosque, animals, trees, scholarships); urgent disasters pinned to the top |
| Donate | Phantom, one transaction, public receipt; balance and devnet checks before the wallet opens |
| Invoice review | AI risk score and reasons, 2-of-3 approval, all-3 when held, single-signer veto |
| Open ledger | Every donation and invoice, read straight from program accounts, with Solana Explorer links |
| My donations | Each gift split over the invoices it paid, the approvers, and the vetoed share |
| Badges | Soulbound badge per cause, claimed with your own donation receipt; grows Bronze → Silver → Gold |
| Faith-based giving | Pick your tradition: Islam (zakat, 2.5%, eligible causes enforced on chain), Christianity (tithe, 10%), Judaism (tzedakah / ma'aser, 10%), Sikhism (dasvandh, 10%), Hinduism & Buddhism (dāna, voluntary). Each gift is labelled on chain |
| Signer panel | Act as any of the three keyholders: queue and decision history |
| Demo mode | A presenter stage: the whole story as six real devnet transactions, with a progress bar, step-by-step visuals and Explorer links |

### Three AI agents

| Agent | Role | Limits |
| --- | --- | --- |
| **AI Auditor** | Scores each invoice against a fair-price table, checks the math, duplicates and vault balance; writes score and hold on chain | Cannot approve or move funds; a hold only raises the number of human signatures needed |
| **Donation assistant** | Turns "I have $100 for kids and animals" into a split across campaigns; one wallet approval for all gifts | Suggests only; the donor edits and signs |
| **Campaign agent** | Turns one sentence from an organiser into a campaign draft with a priced budget | A human reviews every field before it opens on chain |

On the live site the agents run on **Google Gemini** (`GEMINI_API_KEY`, structured JSON output). Claude is also supported through `ANTHROPIC_API_KEY`. Every agent has a deterministic rule engine underneath: any model error or timeout falls back to the rules, so the app keeps working without a key.

| | |
| --- | --- |
| ![AI Auditor hold](docs/screenshots/v2-invoice-review.jpg) | ![Donation assistant](docs/screenshots/v2-assistant.jpg) |
| ![Faith-based giving](docs/screenshots/v2-faith-giving.jpg) | ![Badges](docs/screenshots/v2-badges.jpg) |
| ![My donations](docs/screenshots/v2-my-donations.jpg) | ![Signer panel](docs/screenshots/v2-signers.jpg) |

![Demo mode](docs/screenshots/v2-demo-mode.jpg)

## On chain

- Program: [`Gu1yUXDiByD1bJc32mCkzHESejatt8qFYgDcfuU3RGdu`](https://explorer.solana.com/address/Gu1yUXDiByD1bJc32mCkzHESejatt8qFYgDcfuU3RGdu?cluster=devnet) (devnet)
- Framework: Anchor 1.2, single file [`programs/whitedon/src/lib.rs`](programs/whitedon/src/lib.rs)

| Instruction | Who | Rule |
| --- | --- | --- |
| `create_campaign` | organiser | 1–5 unique signers, threshold ≤ signers, AI Auditor key |
| `donate(amount, kind)` | donor | `kind` 0 gift, 1 zakat, 2 tithe, 3 tzedakah, 4 dasvandh, 5 dāna; zakat only for disaster relief and scholarships |
| `submit_invoice` | organiser | PDA seeded by invoice hash: no duplicates |
| `audit(score, hold)` | AI Auditor key only | pending invoices only |
| `approve` / `veto` | campaign signers | one veto ends it |
| `execute` | anyone | audited, enough approvals (all if held), vault has the funds |
| `claim_badge(category)` | donor | proof = own donation receipt to that cause; non-transferable |

Accounts: `Campaign`, `Donation`, `Invoice`, `Badge` (all PDAs). Tests: 9 passing on a local validator.

**Why Solana:** fractions of a cent per transaction and sub-second finality let us record every receipt, audit verdict and signature, instead of a summary.

## Run it

Requirements: Node 22+, and for the program: Rust, Solana CLI and Anchor 1.2 (we use WSL Ubuntu on Windows).

```bash
# web app
cd app
npm install
cp .env.example .env.local   # optional: private RPC, Gemini or Claude key
npm run dev                  # http://localhost:3000
```

Set Phantom to devnet (Settings → Developer Settings → Testnet Mode → Solana Devnet), connect, and use **Get 500 test dollars** on the wallet card.

```bash
# program (inside WSL / Linux)
bash scripts/build.sh                 # anchor build + keys sync
bash scripts/test.sh --skip-build     # 9 tests on a local validator
bash scripts/deploy.sh                # deploy or upgrade on devnet
node scripts/seed-devnet.mjs          # demo mint, keys, 6 campaigns, gifts, invoices
```

`.keys/` (demo signer, auditor, donor and supplier keys) and `app/.env.local` are git-ignored and never committed. The three signer keys are held by the server **for the demo only**, so a judge can play each role; in production each signer holds their own key.

## Project layout

```
programs/whitedon/src/lib.rs   Anchor program
tests/whitedon.ts              program tests
scripts/                       build, test, deploy, seed, checks
app/app/                       Next.js pages and API routes
app/lib/auditor.ts             AI Auditor (rules + Gemini / Claude)
app/lib/assistant.ts           donation assistant
app/lib/campaignAgent.ts       campaign agent
app/lib/prices.json            fair-price reference used by the Auditor
```

## Limits and next steps

Devnet only, with a test stablecoin. Next: USDC on mainnet, verified organiser onboarding, invoice files on IPFS/Arweave, and signers that are real local partners with their own wallets.

## License

MIT
