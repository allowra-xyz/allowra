import { rpc, call } from "./rhrpc.mjs";
const head = parseInt(await rpc("eth_blockNumber"), 16);
console.log("head", head);
const b = await rpc("eth_getBlockByNumber", ["0x" + (head - 5).toString(16), false]);
console.log("block keys", Object.keys(b).join(","));
console.log(JSON.stringify({ ...b, transactions: b.transactions.length }, null, 1));
// ArbSys arbBlockNumber() 0xa3b1b31d ; arbChainID 0xd127f54a ; arbBlockHash(uint256) 0x2b407a82
const abn = await call("0x0000000000000000000000000000000000000064", "0xa3b1b31d");
console.log("arbBlockNumber", parseInt(abn, 16));
const bh = await call("0x0000000000000000000000000000000000000064", "0x2b407a82" + (head - 5).toString(16).padStart(64, "0"));
console.log("arbBlockHash(head-5)", bh, "== hash?", bh === b.hash);
const permit2 = await rpc("eth_getCode", ["0x000000000022D473030F116dDEE9F6B43aC78BA3", "latest"]);
console.log("permit2 code len", (permit2.length - 2) / 2);
for (const d of [10, 1000, 20000, 200000]) {
  try {
    const p = await rpc("eth_getProof", ["0x5fc5360d0400a0fd4f2af552add042d716f1d168", ["0x0"], "0x" + (head - d).toString(16)]);
    console.log("getProof at head-" + d, "ok, accountProof nodes", p.accountProof.length);
  } catch (e) { console.log("getProof at head-" + d, String(e).slice(0, 160)); }
}
for (const d of [1000, 200000, 2000000]) {
  try {
    const r = await call("0x5fc5360d0400a0fd4f2af552add042d716f1d168", "0x18160ddd", "0x" + (head - d).toString(16));
    console.log("eth_call at head-" + d, "ok", r.slice(0, 20));
  } catch (e) { console.log("eth_call at head-" + d, String(e).slice(0, 160)); }
}
