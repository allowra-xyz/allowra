import { isAddress } from "@/config/brand";
import { LAYOUTS, PERMIT2, STOCK_FACTORY, STOCK_PROXY_CODEHASH, USDG, WETH } from "@/config/chainfacts";

/*
 * AllowraLedger on Robinhood Chain. Deployed 18 Dec 2026: the address, deploy block and deploy transaction live here
 * (one place) and every page, /api/proof and llms.txt read them. Until the address is set, pages say "not deployed yet", the
 * fault and random-check buttons stay disabled, and the board shows the keeper's dry-run snapshot labelled as not published.
 *
 * Constructor parameters, fixed at deploy (reasons in the internal notes, "Parameters"):
 *   publisher            the team's keeper address (the owner fills it in before deploying; it can only publish days)
 *   permit2              0x000000000022d473030f116ddee9f6b43ac78ba3
 *   weth / usdg          0x0bd7…ad73 / 0x5fc5…d168 (their storage layouts below)
 *   stockFactory         0x4783…c046  Robinhood's stock-token factory (tokenAddress(uid) names each official token)
 *   stockProxyCodehash   0x6c1f…5630  runtime code hash of every official stock token
 *   layouts              read on chain with state overrides (scripts/probe-layout2.mjs)
 */
export const DEPLOYED = {
  ledger: "0x9ecbb26421094b4f3ea032e1f53a67c1bd4d953c" as string,
  deployBlock: 141064842,
  deployTx: "0x9a896b2f6691281129cfff8581cc6493923b185046feb6c0b70b87c1183464a2" as string,
  publisher: "0x2c216d080968ad117449f241580e6ffd70958d16" as string,
};

export const PARAMS = {
  permit2: PERMIT2,
  weth: WETH,
  usdg: USDG,
  stockFactory: STOCK_FACTORY,
  stockProxyCodehash: STOCK_PROXY_CODEHASH,
  layouts: LAYOUTS,
  sampleSize: 16,
  maxVersions: 3,
} as const;

/** Local end-to-end runs (anvil, RPC on 127.0.0.1) may point the site at their own deployment. Ignored on any other RPC. */
const LOCAL_RPC = /^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?(\/|$)/.test(process.env.NEXT_PUBLIC_ROBINHOOD_RPC_URL ?? "");
const localLedger = LOCAL_RPC ? (process.env.NEXT_PUBLIC_ALLOWRA_LOCAL_LEDGER ?? "") : "";

export const CONTRACTS = {
  ledger: (isAddress(localLedger) ? localLedger : DEPLOYED.ledger).toLowerCase() as `0x${string}` | "",
  deployBlock: isAddress(localLedger) ? Number(process.env.NEXT_PUBLIC_ALLOWRA_LOCAL_BLOCK ?? 0) : DEPLOYED.deployBlock,
};

export const ledgerLive = () => isAddress(CONTRACTS.ledger);

/** One sentence about the on-chain ledger for meta descriptions and llms.txt; it follows the deploy state. */
export function ledgerSentence(): string {
  return ledgerLive()
    ? "The AllowraLedger contract is deployed on Robinhood Chain: each day published there is one Merkle root tied to the chain's own state root, so anyone can prove a leaf right or record a fault. A day counts as published only where this site marks it so."
    : "The AllowraLedger contract is written and tested but not deployed yet, so no day is published on chain; the numbers shown come from the keeper's dry run at the block named next to them.";
}

/** What each role can do, stated exactly as the contract enforces it. Used on /method, /evidence, /api/proof and llms.txt. */
export const POWERS: string[] = [
  "The publisher (one address fixed at deploy, run by the team) can publish one root per UTC day. It can publish a new version of a day only after someone recorded a fault against the current version, at most three versions per day. It cannot edit or delete anything.",
  "Anyone can anchor a recent block hash (read from the chain's ArbSys precompile, so nobody can choose it), draw a day's random check of 16 leaves, prove those leaves, and record a fault: a wrong value, a pair that was not open, an open pair left out, keys out of order, or a token outside the tracked set. Each fault is proven against the chain's state root at the snapshot block.",
  "There is no owner, no admin key, no fee, no pause, no upgrade and no funds in the contract. Tracked tokens, storage layouts and the publisher are fixed in the constructor.",
  "The team has no other power. Revoking an approval is something only the wallet that gave it can do; ALLOWRA never asks for a signature to revoke.",
  "Robinhood keeps the powers its stock tokens are built with (mint, pause, block, burn, upgrade the implementation). A spender's own admin keeps whatever powers its contract gives it; ALLOWRA reports them, it cannot change them.",
];

/** Team transactions shown on /evidence once they exist: hash + what it proves. Gas is read from each receipt, never typed here. */
export const EVIDENCE_TXS: { hash: string; what: string }[] = [
  { hash: "0x9a896b2f6691281129cfff8581cc6493923b185046feb6c0b70b87c1183464a2", what: "Deployed AllowraLedger with the publisher and parameters listed above." },
];
