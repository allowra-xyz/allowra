import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { encodeAbiParameters, keccak256, pad } from "viem";
import { verifyStateProof, mptGet } from "./mpt.mjs";

// Fixture: real eth_getProof output from anvil (contracts/test/fixtures/state.json, scripts/make-fixtures.mjs).
const f = JSON.parse(readFileSync(new URL("../../contracts/test/fixtures/state.json", import.meta.url), "utf8"));
const enc = (a: string, b: `0x${string}`) => keccak256(encodeAbiParameters([{ type: "address" }, { type: "bytes32" }], [a as `0x${string}`, b]));
const w = (n: number | string) => pad(`0x${BigInt(n).toString(16)}` as `0x${string}`, { size: 32 });

function slots(p: { token: string; owner: string; spender: string; via: number }) {
  const t = p.token.toLowerCase();
  let bb: `0x${string}`, ab: `0x${string}`;
  if (t === f.weth.toLowerCase()) [bb, ab] = [w(f.wethBalanceBase), w(f.wethAllowanceBase)];
  else if (t === f.usdg.toLowerCase()) [bb, ab] = [w(f.usdgBalanceBase), w(f.usdgAllowanceBase)];
  else [bb, ab] = [f.ozBase, `0x${(BigInt(f.ozBase) + 1n).toString(16).padStart(64, "0")}` as `0x${string}`];
  const balanceSlot = enc(p.owner, bb);
  const allowanceSlot = p.via === 0 ? enc(p.spender, enc(p.owner, ab)) : enc(p.spender, enc(p.token, enc(p.owner, w(1))));
  return { allowanceSlot, balanceSlot };
}

test("storage proofs from the fixture give the leaf values", () => {
  let n = 0;
  for (const p of f.pairs) {
    const s = slots(p);
    const r = verifyStateProof(f.stateRoot, { token: p.token, via: p.via, ...s, proof: p, permit2: f.permit2 });
    assert.equal(r.balance, BigInt(p.balance), "balance");
    const a = p.via === 0 ? r.allowanceWord : r.allowanceWord & ((1n << 160n) - 1n);
    assert.equal(a, BigInt(p.allowance), "allowance");
    n++;
  }
  assert.ok(n >= 10);
});

test("a changed node or another root is refused", () => {
  const p = f.pairs[0];
  const s = slots(p);
  const bad = { ...p, balanceSlot: [...p.balanceSlot] };
  bad.balanceSlot[0] = bad.balanceSlot[0].slice(0, -2) + (bad.balanceSlot[0].endsWith("00") ? "01" : "00");
  assert.throws(() => verifyStateProof(f.stateRoot, { token: p.token, via: p.via, ...s, proof: bad }));
  assert.throws(() => verifyStateProof(keccak256("0x01"), { token: p.token, via: p.via, ...s, proof: p }));
  assert.throws(() => mptGet(f.stateRoot, keccak256(p.token), [...p.tokenAccount, p.tokenAccount[0]]));
});
