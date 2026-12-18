# ALLOWRA

ALLOWRA is a public index of token approvals on Robinhood Chain, read from the spender's side. A wallet that approved a contract once can still have those tokens moved by it today, and nobody adds this up per spender. ALLOWRA reads open approvals of the official stock tokens, USDG and WETH (including Permit2 allowances), says how much of the approval history it has read, takes the smaller of the allowance and the wallet's balance, prices it with Chainlink at one block, and hashes each counted day into one Merkle root. `AllowraLedger` takes those roots so that anyone can check them against the chain's own state root; no day has been published on it yet.

## Read this before anything else

This repository is the working code behind https://allowra.xyz.

- **What runs today.** The spender board, spender pages, the address check, the evidence page and the one-click "Recount a spender" (up to 20 random pairs: header hash, Merkle path, live reads and storage proofs, all in your browser, no wallet).
- **Where the data comes from.** Approval events and balances are read from the official Robinhood Chain RPC by the keeper in `keeper/`; every day file records how much of the event history it actually read (`index.complete`, `index.blockShare`), and the site shows that share.
- **The contract.** `AllowraLedger` stores one root per UTC day, anchored to a real block hash, and accepts faults from anyone with a storage proof (wrong value, closed pair, omitted pair, order, scope). It is deployed on Robinhood Chain and its source is verified on the explorer; no day has been published on it yet.
- **Planned, not built.** Seven published days in a row, implementation-change alerts and a paid API for the board (token features, Concept).
- **Not claimed.** A small number is not a safety guarantee, a large one is not proof of wrongdoing, ALLOWRA does not revoke anything, and $ALRA has no promised value.

## Layout

| Path | What it is |
|---|---|
| `src/app/` | Pages and API routes (Next.js App Router). |
| `src/components/` | Interface components (board, recount panel, wallet dialog, evidence tools). |
| `src/config/` | `brand.ts` (name, ticker, token address, links) and `contracts.ts` (ledger address and parameters). |
| `src/lib/` | Merkle tree, Patricia proof checks, header encoding, relay, rate limits and the read models the tests cover. |
| `contracts/` | `AllowraLedger.sol`, `AllowraTrie.sol` and Foundry tests (unit, hostile, fuzz, invariant, Robinhood Chain fork). |
| `keeper/` | Daily count: reads at one block, builds leaves and root, publishes, draws and proves the random check. |
| `scripts/` | Approval and scope indexers, fork fixture, artifacts, `verify-deployment`, explorer kit, local end-to-end run. |
| `data/days/` | Day files (`<day>.json.gz`) the site reads. |
| `public/` | Static images, icons and wallet logos. |

## Run the tests

Node.js 20 or newer.

```
npm install
npm run typecheck
npm test
```

Contracts use [Foundry](https://book.getfoundry.sh/):

```
cd contracts
bash setup.sh
forge test --no-match-contract AllowraFork
```

The fork suite needs a Robinhood Chain RPC and a fresh fixture (storage proofs are only served for recent blocks):

```
node scripts/make-fork-fixture.mjs
ALLOWRA_FORK_URL=<Robinhood Chain RPC URL> forge test --match-contract AllowraFork
```

### What was checked for this snapshot

14 Dec 2026 (UTC), Node.js 25.8.2, forge 1.5.1: `npm run typecheck` exit 0; `npm test` 34 pass / 0 fail; `npm run build` 22 routes; `forge test` 41 passed (36 unit, hostile and fuzz tests in `AllowraLedgerTest`, 4 `AllowraTrieTest`, 1 invariant with 64 runs); fork suite 4 passed against Robinhood Chain block 137341593; local end-to-end browser run on anvil (chain id 4663) with injected wallets, 26 of 26 checks: recount, wallet dialog, add chain, account menu, leaf check, drawSample, deploy from the wallet + `verify-deployment`, no sideways overflow at 360 to 1440 px. Measured deploy gas of AllowraLedger: 3,103,638.
18 Dec 2026 (UTC), from a clean copy of this repository after `npm ci`: `npm run typecheck` exit 0; `npm test` 34 pass / 0 fail; `npm run build` exit 0; `forge test --no-match-contract Fork` 41 passed; `verify-deployment` passed every check against the deployed contract on Robinhood Chain. Not run for this snapshot: a publication of a day on Robinhood Chain.

## Look at the site

```
npm install
npm run build
npm start
```

Open http://localhost:7240. With no configuration it reads the public Robinhood Chain RPC and the day files in `data/days/`. Optional: `NEXT_PUBLIC_ROBINHOOD_RPC_URL` / `ROBINHOOD_RPC_URL` (https URL), `NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID` (32 hex characters; without it the WalletConnect row reads "Not configured on this site yet"), `REDIS_URL` (redis:// URL; without it rate limits are kept per process).

## Contracts

| Contract | Address | Explorer |
|---|---|---|
| AllowraLedger | `0x9ecbb26421094b4f3ea032e1f53a67c1bd4d953c` | [Blockscout](https://robinhoodchain.blockscout.com/address/0x9ecbb26421094b4f3ea032e1f53a67c1bd4d953c) |

AllowraLedger records one root per UTC day with the snapshot block, its state root (from the block header, checked against the hash the chain's ArbSys precompile returns), leaf count, day-file hash and totals. Anyone can anchor a recent block, draw the day's random check of 16 leaves, prove them, and record faults. It has no owner, no admin, no fee, no pause, no upgrade and holds no funds; the publisher can post one root per day and a new version only after a fault (at most three).

## Verify a deployment

```
npm run verify-deployment -- --ledger <address> --tx <deploy tx hash> [--publisher <address>]
```

The script compares the bytecode on Robinhood Chain with the build in this repository and checks the chain id, the creation bytecode, the constructor arguments and the immutables, decodes a real block header with the deployed contract, and prints the deploy gas.

## Add the network to your wallet

| Field | Value |
|---|---|
| Network | Robinhood Chain |
| Chain ID | 4663 |
| Currency | ETH |
| RPC | https://rpc.mainnet.chain.robinhood.com |
| Explorer | https://robinhoodchain.blockscout.com |

The site offers to add it when you connect.

## Data sources and limits

- **Robinhood Chain RPC** (official, or the URL you set): block headers, balances, allowances, Permit2 allowances, ERC-1967 slots and storage proofs. The relay at `/api/rpc` allows only read methods on listed contracts and is rate limited.
- **Chainlink price feeds on Robinhood Chain**: read at the snapshot block; each token shows its feed's age. A token without a feed counts in wallets and allowances but not in dollars (shown as "—").
- **Day files** in `data/days/`: written by the keeper; each carries its coverage of the event history. Pairs approved after the snapshot appear the next day.
- Nothing else is called: no explorer API, no price API outside the chain.

## Token

$ALRA is the ALLOWRA token on Robinhood Chain. Contract address: `0x284264262533e9F77C0FAA4299852E0e384dd79a` (also on https://allowra.xyz/token). Any other address is not ours. It has no promised value. Token features (Concept, not built): implementation-change alerts for spenders you approved and a paid API for the board; the board itself stays free.

## Deploy your own

1. Import the repository into a Next.js host (preset Next.js, root `./`) or use the `Dockerfile` (health check at `/api/health`).
2. Optional environment variables:

| Variable | What it is for | Format |
|---|---|---|
| `NEXT_PUBLIC_ROBINHOOD_RPC_URL`, `ROBINHOOD_RPC_URL` | browser / server RPC | https URL |
| `NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID` | WalletConnect | 32 hex characters |
| `REDIS_URL` | shared rate limits and cache | redis:// or rediss:// URL |
| `ALLOWRA_DAYS_DIR` | extra folder with day files | absolute path |
| `TRUST_PROXY_HEADERS`, `TRUSTED_PROXY_HOPS`, `CLIENT_IP_HEADER` | client IP behind a proxy | see `src/lib/netkey.ts` |

3. Check `/` returns 200 and `/api/health` returns `"ok": true`.
4. Contract: deploy `AllowraLedger` with the constructor arguments in `src/config/contracts.ts` (publisher = your keeper address), put the address and block there, and run `npm run verify-deployment`.
5. Keeper: `ALLOWRA_KEEPER_KEY_FILE` (path to a file holding the publisher key), `ALLOWRA_LEDGER` (address), `ALLOWRA_RPC_URL` (your node; storage proofs need recent state). Run `node keeper/run.mjs --dry-run` first.

## Contributing

Fork the repository, branch from `main`, and run `npm run typecheck`, `npm test` and `npm run build`, and `bash setup.sh && forge test` in `contracts/` before opening a pull request. For a bug, open an issue with the expected and actual behavior and minimal steps. Keep private keys, seed phrases and environment values out of issues.

## Security

Please do not open a public issue for a suspected vulnerability. Use GitHub private vulnerability reporting: open the **Security** tab of this repository and choose **Report a vulnerability**. The contracts, the keeper, the API routes and the in-browser proof checks are in scope; wallets, RPC providers and the explorer are not. There is no bug bounty.

## Notices and license

This project's original code is released under the [MIT License](LICENSE). Geist and Geist Mono are self-hosted under the SIL Open Font License (`src/fonts/OFL-*.txt`). Wallet logos in `public/wallets/` belong to their projects and are used only to identify the wallet. The ALLOWRA name, logo and artwork belong to the project and are not licensed for reuse as a brand.
