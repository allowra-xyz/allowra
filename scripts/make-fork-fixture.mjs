#!/usr/bin/env node
// Fixture for the Robinhood Chain fork test (contracts/test/AllowraFork.t.sol): real open approvals at a recent block, the
// block's header RLP and eth_getProof storage proofs for each pair, written to contracts/test/fixtures/fork.json.
// The official RPC serves proofs only for recent blocks, so run this right before `forge test --match-contract AllowraFork`.
//   node scripts/make-fork-fixture.mjs
import { writeFileSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { decodeAbiParameters, keccak256 } from "viem";
import { rpc, rpcBatch, blockHex } from "../keeper/lib/rpc.mjs";
import { multicall } from "../keeper/lib/multicall.mjs";
import { headerRlp } from "../src/lib/header.mjs";
import { pairSlots } from "../src/lib/slots.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const PERMIT2 = "0x000000000022d473030f116ddee9f6b43ac78ba3";
const WETH = "0x0bd7d308f8e1639fab988df18a8011f41eacad73";
const USDG = "0x5fc5360d0400a0fd4f2af552add042d716f1d168";
const APPROVAL = "0x8c5be1e5ebec7d5bd14f71427d1e84f3dd0314c0f7b2291e5b200ac8c7c3b925";
const P2_APPROVAL = keccak256(new TextEncoder().encode("Approval(address,address,address,uint160,uint48)"));
const addr = (t) => "0x" + t.slice(26).toLowerCase();
const word = (a) => a.slice(2).toLowerCase().padStart(64, "0");

const scope = JSON.parse(readFileSync(join(here, "..", "..", "referensi", "index-cache", "scope.json"), "utf8"));
const kind = new Map([[USDG, "usdg"], [WETH, "weth"]]);
for (const t of scope.tokens) if (t.official) kind.set(t.address, "stock");

const head = Number(BigInt(await rpc("eth_blockNumber", [])));
const from = blockHex(head - 6_000);
const logs = await rpc("eth_getLogs", [{ topics: [APPROVAL], fromBlock: from, toBlock: blockHex(head) }]);
const p2 = await rpc("eth_getLogs", [{ address: PERMIT2, topics: [P2_APPROVAL], fromBlock: from, toBlock: blockHex(head) }]);
const cands = new Map();
for (const l of logs) if (kind.has(l.address.toLowerCase()) && l.topics.length >= 3) cands.set(`${l.address.toLowerCase()}|${addr(l.topics[1])}|${addr(l.topics[2])}|0`, 1);
for (const l of p2) if (kind.has(addr(l.topics[2]))) cands.set(`${addr(l.topics[2])}|${addr(l.topics[1])}|${addr(l.topics[3])}|1`, 1);
const list = [...cands.keys()].map((s) => {
  const [token, owner, spender, via] = s.split("|");
  return { token, owner, spender, via: Number(via) };
});
console.error(`${logs.length} Approval + ${p2.length} Permit2 events in the last 6k blocks, ${list.length} candidate pairs`);

// choose open pairs from the latest values, then fetch the header and every proof at one fresh block in ONE request (the
// node keeps state for recent blocks only); the leaf values are taken from the proofs themselves.
const latestRes = await multicall(list.flatMap((p) => [
  { to: p.token, data: "0x70a08231" + word(p.owner) },
  p.via === 0 ? { to: p.token, data: "0xdd62ed3e" + word(p.owner) + word(p.spender) } : { to: PERMIT2, data: "0x927da105" + word(p.owner) + word(p.token) + word(p.spender) },
]), "latest", { size: 400 });
const open = [];
list.forEach((p, i) => {
  const b = latestRes[i * 2], a = latestRes[i * 2 + 1];
  if (!b.success || !a.success) return;
  const balance = BigInt(b.returnData.slice(0, 66));
  let allowance = BigInt(a.returnData.slice(0, 66));
  if (p.via === 1) allowance = decodeAbiParameters([{ type: "uint160" }, { type: "uint48" }, { type: "uint48" }], a.returnData)[0];
  if (allowance === 0n) return;
  open.push({ ...p, balance, kind: kind.get(p.token) });
});
const pick = [
  ...open.filter((p) => p.kind === "stock" && p.via === 0 && p.balance > 0n).slice(0, 2),
  ...open.filter((p) => p.kind !== "stock" && p.via === 0 && p.balance > 0n).slice(0, 2),
  ...open.filter((p) => p.via === 1).slice(0, 1),
  ...open.filter((p) => p.balance === 0n && p.via === 0).slice(0, 1),
];
if (pick.length < 2) throw new Error(`only ${pick.length} open pairs found; try again later`);
const P2W = (v) => [v & ((1n << 160n) - 1n), (v >> 160n) & ((1n << 48n) - 1n)];
let header, out, block;
for (let attempt = 0; attempt < 30; attempt++) {
  block = Number(BigInt(await rpc("eth_blockNumber", []))) - 1;
  const B = blockHex(block);
  const calls = [{ method: "eth_getBlockByNumber", params: [B, false] }];
  const slots = pick.map((p) => pairSlots(p.kind, p));
  pick.forEach((p, i) => {
    if (p.via === 0) calls.push({ method: "eth_getProof", params: [p.token, [slots[i].allowanceSlot, slots[i].balanceSlot], B] });
    else calls.push({ method: "eth_getProof", params: [p.token, [slots[i].balanceSlot], B] }, { method: "eth_getProof", params: [PERMIT2, [slots[i].allowanceSlot], B] });
  });
  const r = await rpcBatch(calls);
  if (r.some((x) => !x || x.error)) {
    console.error(`  attempt ${attempt + 1}: ${JSON.stringify(r.find((x) => !x || x.error)).slice(0, 120)}`);
    continue;
  }
  header = r[0];
  out = [];
  let k = 1;
  for (const p of pick) {
    let row;
    if (p.via === 0) {
      const g = r[k++];
      row = { tokenAccount: g.accountProof, permit2Account: [], allowanceSlot: g.storageProof[0].proof, balanceSlot: g.storageProof[1].proof, allowance: BigInt(g.storageProof[0].value), expiration: 0n, balance: BigInt(g.storageProof[1].value) };
    } else {
      const g = r[k++], q = r[k++];
      const [amt, exp] = P2W(BigInt(q.storageProof[0].value));
      row = { tokenAccount: g.accountProof, permit2Account: q.accountProof, allowanceSlot: q.storageProof[0].proof, balanceSlot: g.storageProof[0].proof, allowance: amt, expiration: exp, balance: BigInt(g.storageProof[0].value) };
    }
    const openAtB = row.allowance > 0n && (p.via === 0 || row.expiration >= BigInt(header.timestamp));
    if (!openAtB) continue;
    out.push({ token: p.token, owner: p.owner, spender: p.spender, via: p.via, kind: p.kind, allowance: "0x" + row.allowance.toString(16), expiration: Number(row.expiration), balance: "0x" + row.balance.toString(16), tokenAccount: row.tokenAccount, permit2Account: row.permit2Account, allowanceSlot: row.allowanceSlot, balanceSlot: row.balanceSlot });
  }
  break;
}
if (!out || out.length < 2) throw new Error("could not fetch proofs at a recent block");
const rlp = headerRlp(header);
if (keccak256(rlp) !== header.hash) throw new Error("header encoding mismatch");
const fixture = { blockNumber: block, blockHash: header.hash, timestamp: Number(BigInt(header.timestamp)), stateRoot: header.stateRoot, header: rlp, pairs: out };
writeFileSync(join(here, "..", "contracts", "test", "fixtures", "fork.json"), JSON.stringify(fixture, null, 1));
console.error(`fork fixture: block ${block}, ${out.length} pairs (${out.map((p) => `${p.kind}${p.via ? "/permit2" : ""}`).join(", ")})`);
console.log(block);
