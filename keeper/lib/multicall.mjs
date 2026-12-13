import { decodeFunctionResult, encodeFunctionData } from "viem";
import { rpc } from "./rpc.mjs";

export const MULTICALL3 = "0xca11bde05977b3631167028862be2a173976ca11";
const abi = [{ name: "aggregate3", type: "function", stateMutability: "payable", inputs: [{ name: "calls", type: "tuple[]", components: [{ name: "target", type: "address" }, { name: "allowFailure", type: "bool" }, { name: "callData", type: "bytes" }] }], outputs: [{ name: "returnData", type: "tuple[]", components: [{ name: "success", type: "bool" }, { name: "returnData", type: "bytes" }] }] }];

/** Many reads at one block through Multicall3 (each sub-call may fail on its own). Chunks of `size`, a few in flight. */
export async function multicall(calls, block, { size = 500, parallel = 3 } = {}) {
  const chunks = [];
  for (let i = 0; i < calls.length; i += size) chunks.push(calls.slice(i, i + size));
  const out = new Array(chunks.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(parallel, chunks.length) }, async () => {
      while (next < chunks.length) {
        const k = next++;
        const data = encodeFunctionData({ abi, functionName: "aggregate3", args: [chunks[k].map((c) => ({ target: c.to, allowFailure: true, callData: c.data }))] });
        const r = await rpc("eth_call", [{ to: MULTICALL3, data, gas: "0x" + (40_000_000).toString(16) }, block]);
        out[k] = decodeFunctionResult({ abi, functionName: "aggregate3", data: r });
      }
    }),
  );
  return out.flat();
}
