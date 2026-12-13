// RLP of a block header from eth_getBlockByNumber JSON, in the field order the hash covers. Arbitrum Nitro headers end at
// baseFeePerGas; later Ethereum fields are appended only when the node returns them (anvil does).
import { toRlp } from "viem";
const q = (h) => {
  const v = BigInt(h);
  if (v === 0n) return "0x";
  const s = v.toString(16);
  return "0x" + (s.length % 2 ? "0" + s : s);
};
export function headerRlp(b) {
  const f = [b.parentHash, b.sha3Uncles, b.miner, b.stateRoot, b.transactionsRoot, b.receiptsRoot, b.logsBloom, q(b.difficulty), q(b.number), q(b.gasLimit), q(b.gasUsed), q(b.timestamp), b.extraData, b.mixHash, b.nonce];
  const opt = [["baseFeePerGas", q], ["withdrawalsRoot", (x) => x], ["blobGasUsed", q], ["excessBlobGas", q], ["parentBeaconBlockRoot", (x) => x], ["requestsHash", (x) => x]];
  for (const [k, fn] of opt) { if (b[k] === undefined) break; f.push(fn(b[k])); }
  return toRlp(f);
}
