![WhiteDon](docs/banner.png)

# WhiteDon

<p align="center">
  <a href="https://explorer.solana.com/address/Gu1yUXDiByD1bJc32mCkzHESejatt8qFYgDcfuU3RGdu?cluster=devnet"><img alt="network: Solana devnet" src="https://img.shields.io/badge/network-Solana%20devnet-9945FF?style=flat-square&logo=solana&logoColor=white"></a>
  <a href="programs/whitedon/src/lib.rs"><img alt="program: Anchor / Rust" src="https://img.shields.io/badge/program-Anchor%20%2F%20Rust-B7410E?style=flat-square&logo=rust&logoColor=white"></a>
  <img alt="app: Next.js 16" src="https://img.shields.io/badge/app-Next.js%2016-000000?style=flat-square&logo=nextdotjs&logoColor=white">
  <img alt="language: TypeScript" src="https://img.shields.io/badge/language-TypeScript-3178C6?style=flat-square&logo=typescript&logoColor=white">
  <img alt="wallet: Phantom" src="https://img.shields.io/badge/wallet-Phantom-AB9FF2?style=flat-square">
  <img alt="payments: test dollars and Circle devnet USDC" src="https://img.shields.io/badge/payments-test%20dollars%20%2B%20devnet%20USDC-2775CA?style=flat-square">
  <img alt="AI: Gemini + rules" src="https://img.shields.io/badge/AI-Gemini%20%2B%20rules-8E44AD?style=flat-square&logo=googlegemini&logoColor=white">
  <a href="docs/RUN.md"><img alt="tests: 190 passing (144 app, 46 program)" src="https://img.shields.io/badge/tests-190%20passing-2EA44F?style=flat-square"></a>
  <img alt="status: devnet, unaudited" src="https://img.shields.io/badge/status-devnet%20%C2%B7%20unaudited-E3A008?style=flat-square">
  <a href="LICENSE"><img alt="license: MIT" src="https://img.shields.io/badge/license-MIT-3DA639?style=flat-square"></a>
  <a href="https://whitedon.vercel.app"><img alt="live demo: whitedon.vercel.app" src="https://img.shields.io/badge/live%20demo-whitedon.vercel.app-E9A05A?style=flat-square"></a>
  <a href="https://github.com/mehmetali-edr/whitedon"><img alt="source: GitHub" src="https://img.shields.io/badge/source-GitHub-181717?style=flat-square&logo=github&logoColor=white"></a>
</p>

**Spending control for charities: money leaves the vault only for an invoice, to a registered supplier, after an independent signer approves it.**

Live: **[whitedon.vercel.app](https://whitedon.vercel.app)**

![Home page: Trust, with receipts.](docs/screenshots/home.jpg)

## Try to cheat it first

Open the [role sandbox](https://whitedon.vercel.app/sandbox#cheat) and press one button. You need no wallet. Your browser plays a dishonest charity that sends an invoice to its own wallet. The program on Solana refuses it, and you get the link to the failed transaction. It takes about half a minute.

![The program refuses an invoice from the charity to itself](docs/screenshots/try-to-cheat-it.jpg)

> **Status:** Solana devnet, test money, sample campaigns. **No users and no charity partner yet.** WhiteDon plays the charity, signers, accountant, suppliers and witness of the sample campaigns with test keys. They show the rules, not real independence. Not audited.

## How a payment works

1. **Give.** A gift goes into the campaign's vault, which only the program can move.
2. **Invoice.** The charity posts a supplier's invoice. The fingerprint (SHA-256) of the file goes on chain.
3. **Check.** The AI Auditor scores the risk and can put the invoice on hold.
4. **Approve.** Two of the three signers approve, and the independent signer must be one of them. On hold, all three must. One veto ends it.
5. **Pay.** The program pays the supplier directly, never through the charity.
6. **Confirm.** A registered witness confirms that the goods arrived.

| An invoice on hold | A finished payment |
| --- | --- |
| ![Invoice on hold by the AI Auditor](docs/screenshots/invoice-review.jpg) | ![A gift followed to the delivery](docs/screenshots/payment-trail.jpg) |

## What the program enforces

For campaigns on the current rules, which the site uses for every new campaign:

- Only a registered supplier can be paid, never the charity or a signer.
- No payout without the independent signer, who cannot be voted out.
- A hold cannot be removed.
- The same file cannot be invoiced twice in one campaign. A changed copy counts as a new file.
- After a campaign closes, donors can claim back their share of unspent general gifts. Unused zakat stays held; releasing it is not built yet.

Two exceptions to "audited first": if the auditor does not answer in time, **every** signer must approve. If a campaign turns on the disaster fast path, the independent signer alone can pay up to $500 per invoice and $2,000 per day, and the audit comes after.

## What still needs trust

- One person holds the key that verifies real suppliers, independent signers and witnesses. The server holds a sandbox test registrar that verifies test entries; the program lets those work only in test campaigns, which is what the sample campaigns are. On the samples the server also holds two of the three signer keys, but not the independent signer's, so it cannot complete a payout alone. One key can upgrade the program.
- People who agree to lie together can still pass off a false invoice. The program checks who signed, not whether the goods were real.
- The AI Auditor checks prices and flags risk. It can hold an invoice, but it can never approve or pay one. It does not prove that an invoice is true, and it can be wrong.
- Organization approvals and invoice details are kept in WhiteDon's database.

Details and all 25 instructions: [docs/PROGRAM.md](docs/PROGRAM.md).

## What changed since the hackathon

The first version was built for the Dev3pack Global Hackathon in November 2026. Since then:

- Registries, a required independent signer and delivery witnesses.
- Refunds, deadlines and signer replacement. General gifts are refundable. Unused zakat stays held; releasing it is not built yet.
- Signers use their own wallets. In the first version the server held their keys.
- A verified organization opens its own campaign and posts its own invoices.
- Program v7: holds are permanent, and test entries stay out of real campaigns.

<!-- NEW VIDEO GOES HERE: add the link and the video badge when it is ready. -->
New demo video: coming. The [old hackathon video](https://www.youtube.com/watch?v=BFYgi0y2Py4) shows the **first version**, not today's site.

## Run it

```bash
cd app
npm install
npm run dev      # http://localhost:3000, Node 22 or newer
npm test
```

Keys, program build and program tests: [docs/RUN.md](docs/RUN.md).

## Team

**Mehmet Ali Şinik (Mali)**, founder and developer. Computer engineering student at Çanakkale Onsekiz Mart University. Solo for now.

## Next steps

1. A first charity partner, and an independent accountant from outside WhiteDon.
2. The desk key and the upgrade key in a multisig.
3. An external security audit before any real money.

## License

[MIT](LICENSE)
