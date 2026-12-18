import { decodeAbiParameters, keccak256 } from "viem";
import { CONTRACTS, ledgerLive } from "@/config/contracts";
import { PERMIT2 } from "@/config/chainfacts";
import { LEDGER_ABI } from "@/lib/abi";
import { read, rpcBatchLoose, rpcCall } from "@/lib/client";
import type { StateProofJson } from "@/lib/day";
import { leafHash, rootFromProof } from "@/lib/ledgerTree.mjs";
import { headerRlp } from "@/lib/header.mjs";
import { verifyStateProof } from "@/lib/mpt.mjs";

/*
 * "Recount a spender", run in the visitor's browser with plain JSON-RPC reads (the site relay first, then the public RPC).
 * Nothing is signed or sent. For 20 leaves of one spender picked here at random:
 *   1. the snapshot block's header is fetched from the chain and hashed here; its state root must equal the day file's;
 *   2. each leaf is hashed here and walked up its Merkle proof; it must reach the day's root (and, once the contract is
 *      deployed, the root must equal the one the contract stores for that day);
 *   3. each pair's allowance and balance are read at the snapshot block when the node still serves that block, otherwise at
 *      the latest block (changes since the snapshot are then reported as changes, not as errors);
 *   4. leaves that carry a storage proof are checked against the snapshot state root.
 */

export type PickedLeaf = {
  index: number;
  token: { address: string; symbol: string; decimals: number; kind: string };
  owner: string;
  spender: string;
  via: number;
  allowance: string;
  expiration: string;
  balance: string;
  effective: string;
  usdE8: string;
  proof: string[];
  stateProof: StateProofJson | null;
  allowanceSlot: string;
  balanceSlot: string;
};

export type RecountInput = {
  day: number;
  version: number;
  root: string;
  block: number;
  stateRoot: string;
  blockHash: string;
  leaves: PickedLeaf[];
};

export type PairResult = {
  index: number;
  leaf: PickedLeaf;
  inRoot: boolean;
  readAt: "snapshot" | "latest" | "none";
  allowanceNow: bigint | null;
  balanceNow: bigint | null;
  expirationNow: bigint | null;
  same: boolean | null;
  stateProof: "match" | "mismatch" | "absent" | "error";
};

export type Step = { id: string; label: string; state: "pending" | "pass" | "fail" | "info"; value: string };

export type RecountResult = { steps: Step[]; pairs: PairResult[]; summary: { inRoot: number; same: number; changed: number; read: number; proofs: number; proofsOk: number; at: "snapshot" | "latest" | "mixed" | "none" } };

const word = (a: string) => a.slice(2).toLowerCase().padStart(64, "0");
const toBig = (r: unknown) => (typeof r === "string" && /^0x[0-9a-fA-F]+$/.test(r) && r.length >= 66 ? BigInt(r.slice(0, 66)) : null);

async function batched(calls: { method: string; params: unknown[] }[]) {
  const out: (unknown | null)[] = [];
  for (let i = 0; i < calls.length; i += 20) out.push(...(await rpcBatchLoose(calls.slice(i, i + 20))));
  return out;
}

function readsFor(l: PickedLeaf, tag: string) {
  const calls = [{ method: "eth_call", params: [{ to: l.token.address, data: "0x70a08231" + word(l.owner) }, tag] }];
  if (l.via === 0) calls.push({ method: "eth_call", params: [{ to: l.token.address, data: "0xdd62ed3e" + word(l.owner) + word(l.spender) }, tag] });
  else calls.push({ method: "eth_call", params: [{ to: PERMIT2, data: "0x927da105" + word(l.owner) + word(l.token.address) + word(l.spender) }, tag] });
  return calls;
}

export async function recount(input: RecountInput, onStep: (s: Step[], pairs: PairResult[]) => void): Promise<RecountResult> {
  const steps: Step[] = [
    { id: "header", label: "Snapshot block header hashed in this browser", state: "pending", value: "" },
    { id: "root", label: "Leaves walked up to the day's Merkle root", state: "pending", value: "" },
    { id: "chain", label: ledgerLive() ? "Root equals the root stored on AllowraLedger" : "Root on AllowraLedger", state: "pending", value: "" },
    { id: "reads", label: "Allowance and balance read from the token contracts", state: "pending", value: "" },
    { id: "proofs", label: "Storage proofs checked against the snapshot state root", state: "pending", value: "" },
  ];
  const pairs: PairResult[] = input.leaves.map((leaf) => ({ index: leaf.index, leaf, inRoot: false, readAt: "none", allowanceNow: null, balanceNow: null, expirationNow: null, same: null, stateProof: "absent" }));
  const set = (id: string, state: Step["state"], value: string) => {
    const s = steps.find((x) => x.id === id)!;
    s.state = state;
    s.value = value;
    onStep([...steps], [...pairs]);
  };

  // 1. header
  try {
    const b = await rpcCall<Record<string, string>>("eth_getBlockByNumber", ["0x" + input.block.toString(16), false]);
    const h = keccak256(headerRlp(b));
    const ok = h === b.hash && b.hash === input.blockHash && b.stateRoot === input.stateRoot;
    set("header", ok ? "pass" : "fail", ok ? `block ${input.block.toLocaleString("en-US")} hashes to ${h.slice(0, 10)}…; state root matches` : `header hash ${h.slice(0, 10)}…, chain ${String(b.hash).slice(0, 10)}…, file ${input.blockHash.slice(0, 10)}…`);
  } catch {
    set("header", "fail", "the block could not be read");
  }

  // 2. Merkle inclusion
  let inRoot = 0;
  for (const p of pairs) {
    const l = p.leaf;
    const leaf = leafHash(input.day, input.version, { token: l.token.address, owner: l.owner, spender: l.spender, via: l.via, allowance: l.allowance, expiration: l.expiration, balance: l.balance });
    p.inRoot = rootFromProof(leaf, l.index, l.proof) === input.root;
    if (p.inRoot) inRoot++;
  }
  set("root", inRoot === pairs.length ? "pass" : "fail", `${inRoot} of ${pairs.length} leaves reach ${input.root.slice(0, 10)}…`);

  // 3. on-chain root
  if (ledgerLive()) {
    try {
      const d = (await read<{ root: string }>({ to: CONTRACTS.ledger, abi: LEDGER_ABI, fn: "getDay", args: [input.day, input.version] })) as unknown as { root: string };
      const root = /^0x[0-9a-f]{64}$/i.test(d?.root ?? "") ? d.root.toLowerCase() : null;
      const ok = root === input.root.toLowerCase();
      if (root !== null && /^0x0+$/.test(root)) {
        // Nothing is stored for this day and version. The version comes from the day file, so the contract itself is asked
        // whether the day was ever published: only "never" is a note, any published version makes this file a mismatch.
        const [current] = await read<readonly [number, unknown]>({ to: CONTRACTS.ledger, abi: LEDGER_ABI, fn: "currentDay", args: [input.day] });
        if (Number(current) === 0) set("chain", "info", "this day is not published on AllowraLedger: the root is compared with its own day file only");
        else set("chain", "fail", `the contract holds version ${Number(current)} of this day, not version ${input.version}`);
      } else set("chain", ok ? "pass" : "fail", ok ? `day ${input.day} version ${input.version}` : `contract root ${root ? `${root.slice(0, 10)}…` : "not readable"}`);
    } catch {
      set("chain", "fail", "the contract could not be read");
    }
  } else set("chain", "info", "not deployed yet: the root is the keeper's, compared with its own day file only");

  // 4. reads, at the snapshot block when the node still serves it
  const snapTag = "0x" + input.block.toString(16);
  let answers = await batched(pairs.flatMap((p) => readsFor(p.leaf, snapTag)));
  let at: "snapshot" | "latest" = "snapshot";
  if (answers.every((a) => a === null)) {
    answers = await batched(pairs.flatMap((p) => readsFor(p.leaf, "latest")));
    at = "latest";
  }
  let same = 0;
  let changed = 0;
  let readN = 0;
  pairs.forEach((p, i) => {
    const bal = toBig(answers[i * 2]);
    const raw = answers[i * 2 + 1];
    if (bal === null || typeof raw !== "string") return;
    p.readAt = at;
    p.balanceNow = bal;
    if (p.leaf.via === 0) p.allowanceNow = toBig(raw);
    else {
      try {
        const [amount, exp] = decodeAbiParameters([{ type: "uint160" }, { type: "uint48" }, { type: "uint48" }], raw as `0x${string}`);
        p.allowanceNow = amount;
        p.expirationNow = BigInt(exp);
      } catch {
        p.allowanceNow = null;
      }
    }
    if (p.allowanceNow === null) return;
    readN++;
    p.same = p.allowanceNow === BigInt(p.leaf.allowance) && bal === BigInt(p.leaf.balance) && (p.leaf.via === 0 || p.expirationNow === BigInt(p.leaf.expiration));
    if (p.same) same++;
    else changed++;
  });
  set(
    "reads",
    readN === 0 ? "fail" : at === "snapshot" ? (changed === 0 ? "pass" : "fail") : "info",
    readN === 0
      ? "the token contracts could not be read"
      : at === "snapshot"
        ? `${same} of ${readN} pairs equal the leaf at block ${input.block.toLocaleString("en-US")}`
        : `the snapshot block is older than the node keeps; at the latest block ${same} of ${readN} pairs are unchanged and ${changed} moved since`,
  );

  // 5. storage proofs
  let proofs = 0;
  let proofsOk = 0;
  for (const p of pairs) {
    const sp = p.leaf.stateProof;
    if (!sp) continue;
    proofs++;
    try {
      const r = verifyStateProof(input.stateRoot, { token: p.leaf.token.address, via: p.leaf.via, allowanceSlot: p.leaf.allowanceSlot, balanceSlot: p.leaf.balanceSlot, proof: sp });
      const a = p.leaf.via === 0 ? r.allowanceWord : r.allowanceWord & ((1n << 160n) - 1n);
      const exp = p.leaf.via === 0 ? 0n : (r.allowanceWord >> 160n) & ((1n << 48n) - 1n);
      const ok = a === BigInt(p.leaf.allowance) && r.balance === BigInt(p.leaf.balance) && exp === BigInt(p.leaf.expiration);
      p.stateProof = ok ? "match" : "mismatch";
      if (ok) proofsOk++;
    } catch {
      p.stateProof = "error";
    }
  }
  set("proofs", proofs === 0 ? "info" : proofsOk === proofs ? "pass" : "fail", proofs === 0 ? `none of these ${pairs.length} leaves carries a storage proof in the day file (the keeper ships proofs only when it runs on its own node)` : `${proofsOk} of ${proofs} proofs give the leaf's exact values`);

  return { steps, pairs, summary: { inRoot, same, changed, read: readN, proofs, proofsOk, at: readN === 0 ? "none" : at } };
}

/** 20 distinct random positions in [0, n), from the browser's crypto (the server never chooses them). */
export function pickRandom(n: number, k = 20): number[] {
  if (n <= k) return Array.from({ length: n }, (_, i) => i);
  const out = new Set<number>();
  const buf = new Uint32Array(1);
  while (out.size < k) {
    crypto.getRandomValues(buf);
    out.add(buf[0] % n);
  }
  return [...out];
}
