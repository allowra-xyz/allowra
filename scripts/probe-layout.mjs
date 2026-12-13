// Finds the storage layout (balance and allowance mapping bases) of the tracked token families and Permit2 on Robinhood
// Chain, and checks that a block header re-encoded from eth_getBlockByNumber hashes to the block hash.
import { keccak256, encodeAbiParameters, toRlp, numberToHex, pad } from "viem";
import { paced } from "./rhlogs.mjs";
import { headerRlp } from "./lib/header.mjs";

const NVDA = "0xd0601ce157db5bdc3162bbac2a2c8af5320d9eec", USDG = "0x5fc5360d0400a0fd4f2af552add042d716f1d168", WETH = "0x0bd7d308f8e1639fab988df18a8011f41eacad73";
const PERMIT2 = "0x000000000022d473030f116ddee9f6b43ac78ba3";
const TRANSFER = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef", APPROVAL = "0x8c5be1e5ebec7d5bd14f71427d1e84f3dd0314c0f7b2291e5b200ac8c7c3b925";
const P2_APPROVAL = keccak256(new TextEncoder().encode("Approval(address,address,address,uint160,uint48)"));
const OZ = "0x52c63247e1f47db19d5ce0460030c497f067ca4cebf71ba98eeadabe20bace00";
const enc = (a, b) => keccak256(encodeAbiParameters([{ type: "address" }, { type: "bytes32" }], [a, b]));
const head = parseInt(await paced("eth_blockNumber", []), 16);
const blk = await paced("eth_getBlockByNumber", ["0x" + (head - 3).toString(16), false]);
console.log("header re-encoded hash ok:", keccak256(headerRlp(blk)) === blk.hash);
const cands = [...Array(12).keys()].map((i) => pad(numberToHex(i), { size: 32 }));
cands.push(OZ, numberToHex(BigInt(OZ) + 1n, { size: 32 }));
for (const [name, t] of [["NVDA", NVDA], ["USDG", USDG], ["WETH", WETH]]) {
  for (const span of [20000, 400000]) {
    const logs = await paced("eth_getLogs", [{ address: t, topics: [APPROVAL], fromBlock: "0x" + (head - span).toString(16), toBlock: "0x" + head.toString(16) }]).catch((e) => (console.log(String(e).slice(0, 100)), []));
    const l = logs.reverse().find((x) => x.data !== "0x" + "0".repeat(64));
    if (!l) { console.log(name, "no approval in", span); continue; }
    const owner = "0x" + l.topics[1].slice(26), spender = "0x" + l.topics[2].slice(26);
    const allowance = await paced("eth_call", [{ to: t, data: "0xdd62ed3e" + pad(owner).slice(2) + pad(spender).slice(2) }, "latest"]);
    const bal = await paced("eth_call", [{ to: t, data: "0x70a08231" + pad(owner).slice(2) }, "latest"]);
    let found = [];
    for (const c of cands) {
      const s1 = await paced("eth_getStorageAt", [t, enc(owner, c), "latest"]);
      if (BigInt(s1) === BigInt(bal) && BigInt(bal) > 0n) found.push("balanceBase=" + c);
      const s2 = await paced("eth_getStorageAt", [t, enc(spender, enc(owner, c)), "latest"]);
      if (BigInt(s2) === BigInt(allowance) && BigInt(allowance) > 0n) found.push("allowanceBase=" + c);
    }
    console.log(name, "owner", owner, "bal", BigInt(bal), "allow", BigInt(allowance), found.join(" "));
    break;
  }
}
const pl = await paced("eth_getLogs", [{ address: PERMIT2, topics: [P2_APPROVAL], fromBlock: "0x" + (head - 400000).toString(16), toBlock: "0x" + head.toString(16) }]);
console.log("permit2 approvals in 400k blocks", pl.length);
const l = pl[pl.length - 1];
if (l) {
  const owner = "0x" + l.topics[1].slice(26), token = "0x" + l.topics[2].slice(26), spender = "0x" + l.topics[3].slice(26);
  const r = await paced("eth_call", [{ to: PERMIT2, data: "0x927da105" + pad(owner).slice(2) + pad(token).slice(2) + pad(spender).slice(2) }, "latest"]);
  for (const base of [0, 1, 2]) {
    const slot = enc(spender, enc(token, enc(owner, pad(numberToHex(base), { size: 32 }))));
    const s = await paced("eth_getStorageAt", [PERMIT2, slot, "latest"]);
    const v = BigInt(s);
    console.log("permit2 base", base, "packed amount", v & ((1n << 160n) - 1n), "exp", (v >> 160n) & ((1n << 48n) - 1n), "call", r.slice(0, 66 * 2 + 2));
  }
}
