/* Shape of one day file written by the keeper (keeper/snapshot.mjs, format "allowra-day-1"). */

export type DayToken = {
  address: string;
  symbol: string;
  name: string;
  decimals: number;
  kind: "stock" | "usdg" | "weth";
  feed: string | null;
  feedName: string | null;
  feedDescription: string | null;
  priceE8: string | null;
  roundId: string | null;
  updatedAt: number | null;
  ageSec: number | null;
  multiplier: string | null;
};

/** One open pair: t = token index, o = owner, s = spender, v = via (0 ERC-20, 1 Permit2), a = allowance, e = expiration,
 *  b = balance, x = effective (what can be pulled now, raw units), u = dollars (8 decimals). */
export type DayLeaf = { t: number; o: string; s: string; v: number; a: string; e: string; b: string; x: string; u: string };

export type SpenderFacts = { codeSize: number | null; implementation: string | null; admin: string | null; beacon: string | null; adminHasCode: boolean | null; name?: string | null };

export type DaySpender = {
  spender: string;
  wallets: number;
  pairs: number;
  unlimitedPairs: number;
  permit2Pairs: number;
  usdE8: string;
  tokens: { t: number; pairs: number; effective: string; usdE8: string }[];
  facts?: SpenderFacts;
};

export type StateProofJson = { tokenAccount: string[]; permit2Account: string[]; allowanceSlot: string[]; balanceSlot: string[] };

export type DayFile = {
  format: "allowra-day-1";
  day: number;
  version: number;
  snapshot: { block: number; hash: string; timestamp: number; stateRoot: string };
  tokens: DayToken[];
  leaves: DayLeaf[];
  root: string | null;
  leafCount: number;
  totals: { pairs: number; wallets: number; spenders: number; usdE8: string; unpricedPairs: number; candidates: number };
  spenders: DaySpender[];
  /** How much of the approval history the candidate list covers (null = not recorded). blockShare = covered blocks / blocks since each token's creation. */
  index: { targets: number; complete: number; blockShare: number; head: number } | null;
  /** sha256 of the canonical body (everything above), as committed on chain. */
  sha256: string;
  /** Added after the body was hashed: storage proofs for some leaves (leaf index -> proof), and publication facts. */
  proofs?: Record<string, StateProofJson>;
  proofNote?: string;
  chain?: { mode: "dry-run" | "published"; publishTx?: string; anchorTx?: string; sampleSeed?: string | null; sample?: number[] };
};

export const PERMIT2_LABEL = "Permit2";

/** Names for well-known spenders, read from their own contracts (name() or verified source), never guessed. */
export type SpenderLabel = { name: string; source: string };
