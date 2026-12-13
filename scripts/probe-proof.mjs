import { rpc } from "./rhrpc.mjs";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function retry(m, p) { for (let i = 0; i < 8; i++) { try { return await rpc(m, p); } catch (e) { if (!String(e).includes("429")) throw e; await sleep(3000 * (i + 1)); } } throw new Error("429 forever"); }
const head = parseInt(await retry("eth_blockNumber", []), 16);
for (const d of [10, 1000, 5000, 20000, 60000]) {
  try {
    const p = await retry("eth_getProof", ["0x5fc5360d0400a0fd4f2af552add042d716f1d168", ["0x0"], "0x" + (head - d).toString(16)]);
    console.log("getProof at head-" + d, "ok, accountProof nodes", p.accountProof.length, "storageHash", p.storageHash.slice(0,12));
  } catch (e) { console.log("getProof at head-" + d, String(e).slice(0, 160)); }
  await sleep(1500);
}
