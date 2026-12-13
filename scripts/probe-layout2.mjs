// Storage layout of each tracked token family and Permit2, found with eth_call state overrides: every candidate slot of a
// mapping is overridden with a distinct marker in ONE read, and the value balanceOf / allowance returns names the slot.
// (The official RPC has no eth_createAccessList.)  node scripts/probe-layout2.mjs
import { keccak256, encodeAbiParameters, pad, numberToHex } from "viem";
import { paced } from "./rhlogs.mjs";
const T = { NVDA: "0xd0601ce157db5bdc3162bbac2a2c8af5320d9eec", USDG: "0x5fc5360d0400a0fd4f2af552add042d716f1d168", WETH: "0x0bd7d308f8e1639fab988df18a8011f41eacad73" };
const PERMIT2 = "0x000000000022d473030f116ddee9f6b43ac78ba3";
const enc = (a, b) => keccak256(encodeAbiParameters([{ type: "address" }, { type: "bytes32" }], [a, b]));
const OZ = "0x52c63247e1f47db19d5ce0460030c497f067ca4cebf71ba98eeadabe20bace00";
const bases = [...Array(400).keys()].map((i) => pad(numberToHex(i), { size: 32 }));
bases.push(OZ, numberToHex(BigInt(OZ) + 1n, { size: 32 }));
const MARK = 0x5a5a000000n;
const owner = "0x00000000000000000000000000000000000a1b2c", spender = "0x00000000000000000000000000000000000d3e4f", tok = T.USDG;
async function find(to, data, slotOf) {
  const stateDiff = {};
  bases.forEach((b, i) => (stateDiff[slotOf(b)] = pad(numberToHex(MARK + BigInt(i)), { size: 32 })));
  const raw = await paced("eth_call", [{ to, data }, "latest", { [to]: { stateDiff } }]);
  const r = BigInt(raw.slice(0, 66)) & ((1n << 160n) - 1n); // first word; Permit2 packs amount in the low 160 bits
  if (r < MARK || r >= MARK + BigInt(bases.length)) return null;
  return bases[Number(r - MARK)];
}
const out = {};
for (const [name, t] of Object.entries(T)) {
  const balanceBase = await find(t, "0x70a08231" + pad(owner).slice(2), (b) => enc(owner, b));
  const allowanceBase = await find(t, "0xdd62ed3e" + pad(owner).slice(2) + pad(spender).slice(2), (b) => enc(spender, enc(owner, b)));
  out[name] = { token: t, balanceBase, allowanceBase };
  console.log(name, JSON.stringify(out[name]));
}
// Permit2.allowance(owner, token, spender) returns (uint160 amount, uint48 expiration, uint48 nonce): amount = low bits
const p2 = await find(PERMIT2, "0x927da105" + pad(owner).slice(2) + pad(tok).slice(2) + pad(spender).slice(2), (b) => enc(spender, enc(tok, enc(owner, b))));
out.PERMIT2 = { allowanceBase: p2 };
console.log("PERMIT2", JSON.stringify(out.PERMIT2));
console.log("RESULT " + JSON.stringify(out));
