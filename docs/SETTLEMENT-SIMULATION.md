# Settlement simulation (card or Aani → campaign vault, test only)

A guest who pays in dirhams (card on Tap test mode or the simulated page, or the simulated Aani) can
choose how the payment is accounted for when they confirm it. The server fixes the choice in the
payment's terms.

| Mode | What happens on Solana |
| --- | --- |
| **AED only** (default) | Nothing. The payment stays in dirhams. Records made before the modes are AED only. |
| **Settlement simulation** | After the payment is verified with the provider, a separate test key, “WhiteDon settlement partner (simulation)”, runs the real `donate` instruction once, with test tokens, into the campaign's vault on a test program. |

It rehearses what a licensed partner would do: take the dirhams, convert them and fund the vault.
No real money is converted and every page says “Simulation”.

## Where it can run

All of these must hold, when the person confirms and again before anything is signed
(`lib/settlement/model.ts` `simProblem`):

- `GUEST_SETTLEMENT_SIM=on`
- the program is not the live program (`chain-config.json`)
- the cluster's genesis hash is devnet, or the RPC is a local validator that is neither mainnet nor testnet
- the payment provider is in test mode (the simulated provider, a Tap `sk_test_` key, the N-Genius sandbox)
- the partner's test key is set (`GUEST_SETTLEMENT_KEY` on a preview, `../.keys/settlement-partner.json` locally)

In today's production configuration the flag is off and the program is the live one, so the option is
shown disabled with the reason, and the server refuses it.

## The quote

A synthetic quote (`source: "synthetic, test"`, version 1): the fixed peg of 3.6725 AED per test dollar,
whole fils in, whole token units out (rounded down), valid 30 minutes. The page shows what was paid,
an example provider cost and who bears it (the sample charity), an example conversion cost, and what
goes to the vault. The vault gets the full converted amount: the zakat the person chose is never
reduced. An expired or missing quote stops the settlement; the payment page asks the owner to confirm
a new one.

## One donation, attempts, one funding

- Each confirmed quote becomes a **donation intent** (institution, campaign, program and cluster, fund,
  amount, currency, quote id and version, mode). Payment attempts are separate records under it.
- "Try again" checks the last attempt with the provider first: only a failed or cancelled attempt
  frees a second charge. If two charges really happen, both are kept; the later one is marked a
  possible duplicate, put in the review queue, and never funded.
- The settlement record is keyed by the intent: at most one vault funding per donation. States:
  planned, signed, submitted, confirmed, verified, needs_review.
- The signature, the blockhash limit and the signed bytes are saved **before** sending. Recovery looks
  the signature up first; while the blockhash is valid only the same bytes are resent; a new
  transaction is built only when the old one failed on chain, or its blockhash expired (finalized
  height past the limit) and it is in neither the signature status nor the partner's history.
  Another gift taking the donation index first makes the transaction fail; that is a proven failure,
  so a new one is built.
- No key lock is held during network calls: a worker takes a 90-second lease in the record.
- A random settlement id is hashed into the memo (`whitedon:settle:<sha256>`), so the gift can be found
  on chain with no private data.

## Checked before “done”

Program, cluster, token, campaign, kind (zakat for a zakat intent, gift for sadaqah), amount in units,
signature, signer (the partner), the donation record and the memo. Any difference goes to
`needs_review`, never to success.

## What is shown to whom

- The link between the AED record and the vault gift (signature, donation record) is shown only to the
  browser that owns the payment.
- On chain the donor is the partner, labelled “Settlement partner (simulation)” in donor lists, never
  as the guest. No identity, contact, wealth or private receipt key goes on chain.
- The gift is counted once: the guest's statement and practice period count the AED payment (when the
  person counts it, see `ZAKAT-PERIOD-LINK.md`); the partner's gift never appears there.

## Events

Collected (the provider), settled to the charity account and allocated to the campaign (the partner,
simulation), moved to the vault (Solana, checked by WhiteDon), then invoice approved, supplier paid and
delivered: these three come only from the campaign's own records on chain and are labelled
campaign-level evidence; they never claim that this gift reached a given person.

## Refunds and chargebacks after settlement

They do not undo the chain. The settlement record keeps each bank event once and is marked for review;
there is no automatic reversal.

## Tests

`tests/settlement.test.mts` runs the engine against a fake chain (an in-memory ledger with donation
indexes, block heights, dropped and failed transactions): the success webhook three times, the browser
never returning, a process stopped right after the chain submit, two workers at once, wrong mint,
campaign, program, kind, amount and cluster, AED only, an expired quote, a refund after settlement, and
another gift taking the donation index.

Also covered there: an error seen only at "processed" or "confirmed" waits (a rebuild needs the error
to be finalized); a success counts as landed from "confirmed" and "verified" only once finalized; an
RPC read that lags or fails, a vault that reads null and a donation account not visible yet all mean
"wait", never needs_review; a partner with too few test tokens or too little SOL is "blocked" with the
reason and uses up no attempt; two retries at once leave one new attempt (the other is told it is
already being tried again).

### Local validator run (the real program)

`scripts/settlement-localnet.mts` runs the same engine with the real chain port against a local
validator that loads the v9.1 program build. It holds no keys: every keypair is made in memory and
funded by the validator. It refuses to run on anything but a local validator.

```
# WSL
solana-test-validator --reset --ledger /tmp/wd-settle-ledger \
  --bpf-program 4Tdr913yzFNB2XS9vbdLEVqGttYYgNwQHhbePNqhPxDX ~/wd-zakat/build/target/deploy/whitedon.so
# app/
npx tsx scripts/settlement-localnet.mts
```

Cases: the happy path with the real donate instruction (vault +272294077 for AED 1,000); a process
stopped right after the send and restarted after the lease (the same transaction is found, one
attempt, funded once); a record whose token differs from the vault's refused; a record expecting
another campaign than the funded one refused. Last run: 6 of 6 passed.

## An order call that never answered

Each payment attempt is saved (state "unknown", with the time it was opened) **before** the provider
is asked for an order. If the provider does not answer (time-out), the attempt stays "unknown" and
the donation cannot be paid again: a second charge is refused until the first is settled.

What cannot be checked: neither Tap nor N-Genius is looked up here by our own merchant reference, so an
order the provider opened during a time-out is not found by the app. Why no money could be taken: the
payment page's address only ever comes back in that same answer, so it never reached the person, and
nobody could enter a card on it. After 60 minutes without a page the attempt is "cancelled" and a new
attempt can be opened. If a provider later offers a lookup by merchant reference, ask it first
(`openingState` in `lib/settlement/model.ts` is where that answer would go).

## The partner's balance

Before signing, the engine reads the partner's test-token account and SOL. Too little of either sets
"blocked" with a plain reason ("The settlement partner's test wallet has $X in test tokens and this
settlement needs $Y…") and waits; no attempt is used up. The partner on the preview was topped up to
3,428.18 test dollars and 0.068 SOL (at least 12 payments of AED 1,000).
