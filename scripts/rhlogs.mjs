// Paced log reader for the official Robinhood Chain RPC: windows of at most 10,000,000 blocks with an address filter,
// halved when the node says the answer is too large, waiting out rate limits (never skipping a range).
import { rpcRaw } from "./rhrpc.mjs";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let last = 0;
export const PACE_MS = Number(process.env.PACE_MS ?? 350);

/** One JSON-RPC call, paced, retried on rate limits and network errors. Throws on any other error. */
export async function paced(method, params) {
  for (let attempt = 0; ; attempt++) {
    const wait = last + PACE_MS - Date.now();
    if (wait > 0) await sleep(wait);
    last = Date.now();
    let j;
    try {
      j = JSON.parse(await rpcRaw(JSON.stringify({ jsonrpc: "2.0", id: 1, method, params })));
    } catch (e) {
      if (attempt > 6) throw e;
      await sleep(3000 * (attempt + 1));
      continue;
    }
    if (!j.error) return j.result;
    const msg = JSON.stringify(j.error);
    if (/429|rate limit/i.test(msg) && attempt < 30) {
      const w = attempt < 3 ? 8_000 : 30_000;
      process.stderr.write(`  rate limited, waiting ${w / 1000} s\n`);
      await sleep(w);
      continue;
    }
    const err = new Error(msg);
    err.rpc = j.error;
    throw err;
  }
}

/** All logs for one filter (address + topics) between from and to, splitting windows the node refuses as too large. */
export async function allLogs(filter, from, to, { span = 10_000_000, onWindow } = {}) {
  const out = [];
  const stack = [];
  for (let hi = to; hi >= from; hi -= span) stack.push([Math.max(from, hi - span + 1), hi]);
  while (stack.length) {
    const [lo, hi] = stack.pop();
    try {
      const logs = await paced("eth_getLogs", [{ ...filter, fromBlock: "0x" + lo.toString(16), toBlock: "0x" + hi.toString(16) }]);
      out.push(...logs);
      onWindow?.(lo, hi, logs.length, out.length);
    } catch (e) {
      if (/exceeds limit|too many|too large|query returned more/i.test(e.message) && hi > lo) {
        const mid = lo + Math.floor((hi - lo) / 2);
        stack.push([mid + 1, hi], [lo, mid]);
        continue;
      }
      throw e;
    }
  }
  return out;
}

/**
 * Streaming variant: windows in block order, each window's logs handed to onLogs(logs, lo, hi) before the next is read, so
 * nothing piles up in memory and a caller can save progress after every window. Same splitting and rate-limit handling.
 */
export async function eachLogs(filter, from, to, onLogs, { span = 10_000_000 } = {}) {
  const stack = [];
  for (let hi = to; hi >= from; hi -= span) stack.push([Math.max(from, hi - span + 1), hi]);
  while (stack.length) {
    const [lo, hi] = stack.pop();
    let logs;
    try {
      logs = await paced("eth_getLogs", [{ ...filter, fromBlock: "0x" + lo.toString(16), toBlock: "0x" + hi.toString(16) }]);
    } catch (e) {
      if (/exceeds limit|too many|too large|query returned more/i.test(e.message) && hi > lo) {
        const mid = lo + Math.floor((hi - lo) / 2);
        stack.push([mid + 1, hi], [lo, mid]);
        continue;
      }
      throw e;
    }
    await onLogs(logs, lo, hi);
  }
}
