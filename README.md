![WhiteDon: Kindness deserves proof, not promises.](docs/banner.png)

# WhiteDon

<p align="center">
  <a href="https://whitedon.vercel.app"><img alt="live demo: whitedon.vercel.app" src="https://img.shields.io/badge/live%20demo-whitedon.vercel.app-138453?style=flat-square"></a>
  <a href="https://explorer.solana.com/address/Gu1yUXDiByD1bJc32mCkzHESejatt8qFYgDcfuU3RGdu?cluster=devnet"><img alt="network: Solana devnet" src="https://img.shields.io/badge/network-Solana%20devnet-9945FF?style=flat-square&logo=solana&logoColor=white"></a>
  <a href="programs/whitedon/src/lib.rs"><img alt="program: Anchor / Rust" src="https://img.shields.io/badge/program-Anchor%20%2F%20Rust-B7410E?style=flat-square&logo=rust&logoColor=white"></a>
  <img alt="app: Next.js 16, TypeScript" src="https://img.shields.io/badge/app-Next.js%2016%20%2F%20TypeScript-000000?style=flat-square&logo=nextdotjs&logoColor=white">
  <a href="docs/RUN.md#tests"><img alt="tests: 353 (307 app, 46 program)" src="https://img.shields.io/badge/tests-353-2EA44F?style=flat-square"></a>
  <img alt="status: devnet, unaudited" src="https://img.shields.io/badge/status-devnet%20%C2%B7%20unaudited-E3A008?style=flat-square">
  <a href="LICENSE"><img alt="license: MIT" src="https://img.shields.io/badge/license-MIT-3DA639?style=flat-square"></a>
</p>

**WhiteDon helps licensed charities show zakat givers what their zakat paid for: each payment is tied to a supplier's invoice, an independent approval and a delivery confirmation that anyone can check.**

**[Open the live site](https://whitedon.vercel.app)** · **[Follow one zakat gift](https://whitedon.vercel.app/track/CdanSah5ouwdXWcJQkXD3ugaUriggBdXuwaFa2RuEDv9)** · **[Try to cheat it, no wallet needed](https://whitedon.vercel.app/sandbox#cheat)**

![Home page: Trust, with receipts. See what your zakat paid for, and the proof.](docs/screenshots/home.jpg)

> **Status:** a working prototype on Solana devnet, with test money and sample campaigns. **No users and no charity partner yet.** WhiteDon plays the charity, signers, accountant, suppliers and witness of the sample campaigns with test keys. They show the rules, not real independence. Not audited.

## The problem

Zakat is a duty, so a giver wants to know that it reached people who are eligible. We believe most givers get a thank-you message or a yearly total, and rarely see the invoice, who approved it or whether the goods arrived. A charity can spend every coin correctly and still have no simple way to prove it.

WhiteDon is for licensed charities that have to account for zakat, and for the givers who want to see the proof. We want to start with small and mid-size charities in Türkiye.

## See it in two minutes

1. **[Follow one zakat gift](https://whitedon.vercel.app/track/CdanSah5ouwdXWcJQkXD3ugaUriggBdXuwaFa2RuEDv9)** from the vault to the invoice, the signatures, the payment, the delivery and a recipient's one-time code. It is a sample, and every step links to Solana.
2. **[Try to cheat it](https://whitedon.vercel.app/sandbox#cheat).** The page starts it on its own, no wallet needed. Your browser plays a dishonest charity that sends an invoice to its own wallet. The program on Solana refuses it, and you get the link to the failed transaction. It takes about half a minute.

| One zakat, start to finish | The program refuses a charity that tries to pay itself |
| --- | --- |
| ![A zakat gift followed to the delivery](docs/screenshots/payment-trail.jpg) | ![The refused invoice in the role sandbox](docs/screenshots/try-to-cheat-it.jpg) |

## How a payment works

1. **Give.** A gift goes into the campaign's vault, which only the program can move. Zakat is counted apart from other gifts.
2. **Invoice.** The charity posts a supplier's invoice. The fingerprint (SHA-256) of the file goes on chain. To spend zakat, the charity also tags the invoice with the class of recipients (asnaf) it serves.
3. **Check.** The AI Auditor scores the risk and can put the invoice on hold.
4. **Approve.** On this site two of the three signers must approve, and the independent signer must be one of them. On hold, all three must. One veto ends it.
5. **Pay.** The program pays the supplier directly, never through the charity.
6. **Confirm.** A registered witness can confirm that the goods arrived. A recipient can confirm with a one-time code, without a name or a wallet on chain.

## Why Solana

The rules about who can be paid should not depend on trusting our database. On Solana the program holds the money and applies the rules, and anyone can look up the result. Every gift, invoice, approval, payment and delivery is its own transaction, so fees have to stay very low. The chain has a limit too: it cannot prove that an invoice is honest. That is why an independent signer and a witness are part of the rules.

## Zakat

![Zakat calculator](docs/screenshots/zakat-calculator.jpg)

- **Calculator.** Cash, gold by karat, silver, investments, business stock and debts, with live metal prices. It can also read the balances of Solana and EVM wallets from their addresses. It compares gold and silver nisab and never picks one for you. If a price is missing it says "unknown", not "no zakat due".
- **Zakat wallet.** Tracks the lunar year (hawl), splits a payment across campaigns in the zakat category and keeps a yearly statement. You can also pay for someone else; their name stays in your browser.
- **A separate zakat ledger on chain.** The program accepts zakat only for disaster relief and scholarships. An invoice without an asnaf tag can be paid only from other gifts.
- **Books for the charity.** [Zakat collected, paid out and still held](https://whitedon.vercel.app/org/zakat), by campaign and by class of recipient.
- **Card and Aani, in test mode.** The card page is Tap Payments' test page; the Aani payment is simulated. By default the payment stays in dirhams. If the giver chooses the vault, WhiteDon's test partner sends test tokens to it on Solana devnet, recorded as the partner's gift, not the giver's, and kept out of the site's totals.

**What WhiteDon does not do.** It does not collect zakat, decide who is eligible or give a fatwa. In a real campaign the licensed charity and its scholars do that, and WhiteDon only records what happens. The sample campaigns have had no eligibility review. A lawyer still has to confirm this setup before any pilot.

## What the program enforces

For campaigns on the current rules, which the site uses for every new campaign:

- Only a registered supplier can be paid, never the charity or a signer.
- No payout without the independent signer, who cannot be voted out.
- A hold cannot be removed.
- The same file cannot be invoiced twice in one campaign. A changed copy counts as a new file.
- After a campaign closes, donors can claim back their share of unspent general gifts. Unused zakat stays held; releasing it is not built yet.

Two exceptions to "audited first": if the auditor does not answer in time, **every** signer must approve. If a campaign turns on the disaster fast path, the independent signer alone can pay up to $500 per invoice and $2,000 per day, and the audit comes after.

![An invoice the AI Auditor put on hold](docs/screenshots/invoice-review.jpg)

## What still needs trust

- **Keys.** One person holds the key that verifies real suppliers, independent signers and witnesses, and one key can upgrade the program. The server holds a sandbox registrar that verifies test entries; the program lets those work only in test campaigns, which is what the samples are. On the samples the server also holds two of the three signer keys, but not the independent signer's, so it cannot complete a payout alone.
- **People.** People who agree to lie together can still pass off a false invoice. The program checks who signed, not whether the goods were real.
- **The AI Auditor.** Fixed rules always run, and Gemini adds to them on some invoices. It can hold an invoice, but it can never approve or pay one. It does not prove that an invoice is true, and it can be wrong.
- **Records off chain.** Organization approvals and invoice details are kept in WhiteDon's database.

All 31 instructions: [docs/PROGRAM.md](docs/PROGRAM.md).

## What changed since the hackathon

The first version was built for the Dev3pack Global Hackathon in November 2026. Back then our server held the signer keys, so the multisig was only a demo. Since then:

- A charity's signers can use their own wallets, and an independent signer is mandatory on new campaigns.
- Only registered suppliers can be paid, and a registered witness can confirm a delivery on chain.
- Holds are permanent. Campaigns have deadlines, signer replacement and refunds of general gifts.
- A verified organization can open its own campaign and post its own invoices.
- Zakat comes first: the separate ledger, asnaf tags, recipient codes, the calculator and the zakat wallet (program v9.1).
- A new design, and a page that shows [what is real and what is a sample](https://whitedon.vercel.app/about).

<!-- NEW VIDEO GOES HERE: add the link and the video badge when it is ready. -->
A new demo video is coming. The [old hackathon video](https://www.youtube.com/watch?v=BFYgi0y2Py4) shows the **first version**, not today's site.

## Run it

```bash
cd app
npm install
npm run dev      # http://localhost:3000, Node 22 or newer
npm test
```

Keys, program build and program tests: [docs/RUN.md](docs/RUN.md).

## Who is behind it

- **Mehmet Ali Şinik (Mali)**, Founder & Developer. Computer engineering student at Çanakkale Onsekiz Mart University.
- **Samet Ergüç**, Co-founder, Product & Partnerships.
- **Zeynep Özataş**, Partnerships & Communications.

## Next steps

1. One licensed charity records one real, already paid purchase, checked by an accountant from outside WhiteDon. No money moves through us.
2. Advice from a scholar and a lawyer on unused zakat and the legal setup.
3. The desk key and the upgrade key in a multisig, and a security audit, before any real money.

## License

[MIT](LICENSE). Pictures on the site are illustrations, not photos of real recipients.
