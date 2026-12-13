import "server-only";
import type { DayFile, DayLeaf, DaySpender, DayToken } from "@/lib/day";
import { allDays, dayList, latestDay } from "@/lib/server/days";
import { buildLevels, leafHash, proofOf, rootOf } from "@/lib/ledgerTree.mjs";

/*
 * Read models built from the day files. The Merkle tree of a day is rebuilt here once per process (and checked against the
 * root in the file) so leaf proofs can be served; a file whose leaves do not give its root is reported, not shown.
 */

type Tree = { levels: string[][]; ok: boolean };
const g = globalThis as unknown as { __allowraTrees?: Map<string, Tree> };
const trees = (g.__allowraTrees ??= new Map());

export function treeOf(d: DayFile): Tree {
  const id = `${d.day}:${d.version}:${d.sha256}`;
  let t = trees.get(id);
  if (!t) {
    const hashes = d.leaves.map((l) => leafHash(d.day, d.version, { token: d.tokens[l.t].address, owner: l.o, spender: l.s, via: l.v, allowance: l.a, expiration: l.e, balance: l.b }));
    const levels = hashes.length ? buildLevels(hashes) : [[]];
    t = { levels, ok: hashes.length > 0 && rootOf(levels) === d.root };
    trees.set(id, t);
  }
  return t;
}

export function leafProof(d: DayFile, index: number): string[] {
  return proofOf(treeOf(d).levels, index);
}

export type BoardRow = {
  rank: number;
  spender: string;
  name: string | null;
  usdE8: string;
  wallets: number;
  pairs: number;
  unlimitedPairs: number;
  permit2Pairs: number;
  topTokens: { symbol: string; address: string; usdE8: string; pairs: number }[];
  kind: "contract" | "wallet" | "unknown";
  upgradeable: boolean | null;
  adminIsWallet: boolean | null;
};

function kindOf(s: DaySpender): BoardRow["kind"] {
  if (!s.facts || s.facts.codeSize === null) return "unknown";
  return s.facts.codeSize > 0 ? "contract" : "wallet";
}

export function boardRows(d: DayFile, limit = 500): BoardRow[] {
  return d.spenders.slice(0, limit).map((s, i) => ({
    rank: i + 1,
    spender: s.spender,
    name: s.facts?.name ?? null,
    usdE8: s.usdE8,
    wallets: s.wallets,
    pairs: s.pairs,
    unlimitedPairs: s.unlimitedPairs,
    permit2Pairs: s.permit2Pairs,
    topTokens: s.tokens.slice(0, 4).map((t) => ({ symbol: d.tokens[t.t].symbol, address: d.tokens[t.t].address, usdE8: t.usdE8, pairs: t.pairs })),
    kind: kindOf(s),
    upgradeable: s.facts ? Boolean(s.facts.implementation || s.facts.beacon) : null,
    adminIsWallet: s.facts?.admin ? s.facts.adminHasCode === false : null,
  }));
}

export type DaySummary = {
  day: number;
  version: number;
  date: string;
  block: number;
  timestamp: number;
  stateRoot: string;
  root: string | null;
  leafCount: number;
  sha256: string;
  totals: DayFile["totals"];
  mode: "dry-run" | "published";
  treeOk: boolean;
  proofs: number;
  publishTx: string | null;
};

export function summary(d: DayFile): DaySummary {
  return {
    day: d.day,
    version: d.version,
    date: new Date(d.day * 86400 * 1000).toISOString().slice(0, 10),
    block: d.snapshot.block,
    timestamp: d.snapshot.timestamp,
    stateRoot: d.snapshot.stateRoot,
    root: d.root,
    leafCount: d.leafCount,
    sha256: d.sha256,
    totals: d.totals,
    mode: d.chain?.mode ?? "dry-run",
    treeOk: treeOf(d).ok,
    proofs: Object.keys(d.proofs ?? {}).length,
    publishTx: d.chain?.publishTx ?? null,
  };
}

export const latest = () => latestDay();
export const days = () => dayList();
export const dayByNumber = (n: number) => allDays().get(n) ?? null;

export type LeafView = DayLeaf & { index: number; token: DayToken; hasProof: boolean };

export function leavesOf(d: DayFile, pred: (l: DayLeaf) => boolean, limit = 5000): LeafView[] {
  const out: LeafView[] = [];
  for (let i = 0; i < d.leaves.length && out.length < limit; i++) {
    const l = d.leaves[i];
    if (pred(l)) out.push({ ...l, index: i, token: d.tokens[l.t], hasProof: Boolean(d.proofs?.[i]) });
  }
  return out;
}

export function spenderOf(d: DayFile, spender: string) {
  const i = d.spenders.findIndex((s) => s.spender === spender);
  return i < 0 ? null : { rank: i + 1, s: d.spenders[i] };
}

/** History of one spender across the loaded days (oldest first). */
export function spenderHistory(spender: string) {
  return days()
    .slice()
    .reverse()
    .map((d) => {
      const s = d.spenders.find((x) => x.spender === spender);
      return { day: d.day, date: summary(d).date, usdE8: s?.usdE8 ?? "0", wallets: s?.wallets ?? 0, pairs: s?.pairs ?? 0, implementation: s?.facts?.implementation ?? null };
    });
}

export function priceAgeLine(d: DayFile) {
  const priced = d.tokens.filter((t) => t.priceE8);
  const ages = priced.map((t) => t.ageSec ?? 0).sort((a, b) => a - b);
  return { priced: priced.length, tokens: d.tokens.length, medianAge: ages.length ? ages[Math.floor(ages.length / 2)] : null, maxAge: ages.length ? ages[ages.length - 1] : null };
}
