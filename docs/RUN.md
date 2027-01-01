# Run it and test it

## Web app

You need Node 22 or newer.

```bash
cd app
npm install
cp .env.example .env.local   # optional: your own devnet RPC, a Gemini or Claude key
npm run dev                  # http://localhost:3000
```

The pages read the live devnet program. On the public RPC the first load is slow, so set your own RPC in `.env.local` if you can. Actions that WhiteDon's server signs (test dollars, the AI Auditor, funding a sandbox) need its devnet keys, which are not in this repository. Use the live site for those.

## Tests

353 tests: 307 for the app and 46 for the program. The app tests passed on 2 January 2027; the program was not changed since its tests passed on 30 December 2026.

```bash
cd app && npm test                    # app
```

```bash
# program: Linux or WSL with Rust, the Solana CLI, Anchor 1.2 and nvm
npm install
bash scripts/build.sh                 # on a fresh clone this makes a new program id and writes it into the code
bash scripts/test.sh --skip-build     # local validator, about 4 minutes
```
