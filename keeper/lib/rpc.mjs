// JSON-RPC client for the keeper. ALLOWRA_RPC_URL (optional) points it at any Robinhood Chain node; without it the official
// RPC is used, its host resolved through DNS-over-HTTPS (some networks answer that hostname with a hijacked address).
// Paced, waits out rate limits, never skips a request. Reads only, except send() for signed raw transactions.
import https from "node:https";

const HOST = "rpc.mainnet.chain.robinhood.com";
const CUSTOM = process.env.ALLOWRA_RPC_URL || "";
export const PACE_MS = Number(process.env.PACE_MS ?? 250);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let ips = null;
async function resolve() {
  if (ips) return ips;
  const r = await fetch(`https://cloudflare-dns.com/dns-query?name=${HOST}&type=A`, { headers: { accept: "application/dns-json" } });
  const j = await r.json();
  ips = (j.Answer ?? []).filter((a) => a.type === 1).map((a) => a.data);
  if (!ips.length) throw new Error("DoH returned no A record");
  return ips;
}

async function postRaw(body) {
  if (CUSTOM) {
    const r = await fetch(CUSTOM, { method: "POST", headers: { "content-type": "application/json" }, body });
    return await r.text();
  }
  const [ip] = await resolve();
  return await new Promise((res, rej) => {
    const req = https.request(
      { host: ip, servername: HOST, path: "/", method: "POST", headers: { host: HOST, "content-type": "application/json", "content-length": Buffer.byteLength(body) }, timeout: 60000 },
      (r) => {
        let s = "";
        r.on("data", (c) => (s += c));
        r.on("end", () => res(s));
      },
    );
    req.on("error", rej);
    req.on("timeout", () => req.destroy(new Error("timeout")));
    req.end(body);
  });
}

let last = 0;
/** One call, paced, retried on rate limits and network errors. Throws with the node's error object on anything else. */
export async function rpc(method, params = []) {
  for (let attempt = 0; ; attempt++) {
    const wait = last + PACE_MS - Date.now();
    if (wait > 0) await sleep(wait);
    last = Date.now();
    let j;
    try {
      j = JSON.parse(await postRaw(JSON.stringify({ jsonrpc: "2.0", id: 1, method, params })));
    } catch (e) {
      if (attempt > 6) throw e;
      await sleep(2000 * (attempt + 1));
      continue;
    }
    if (!j.error) return j.result;
    const msg = JSON.stringify(j.error);
    if (/429|rate limit|too many/i.test(msg) && attempt < 40) {
      process.stderr.write(`  rate limited (${method}), waiting ${attempt < 2 ? 5 : 30} s\n`);
      await sleep(attempt < 2 ? 5000 : 30000);
      continue;
    }
    const err = new Error(`${method}: ${msg}`);
    err.rpc = j.error;
    throw err;
  }
}

export const blockHex = (n) => "0x" + n.toString(16);

/** Several calls in one HTTP request (one round trip, one rate-limit hit). Returns results in order; an entry that failed
 *  is { error }. Retries the whole batch on rate limits. */
export async function rpcBatch(calls, { retries = 40, waitMs = 15000 } = {}) {
  for (let attempt = 0; ; attempt++) {
    const wait = last + PACE_MS - Date.now();
    if (wait > 0) await sleep(wait);
    last = Date.now();
    let j;
    try {
      j = JSON.parse(await postRaw(JSON.stringify(calls.map((c, id) => ({ jsonrpc: "2.0", id, method: c.method, params: c.params })))));
    } catch (e) {
      if (attempt > 6) throw e;
      await sleep(1000);
      continue;
    }
    if (!Array.isArray(j)) {
      const msg = JSON.stringify(j.error ?? j);
      if (/429|rate limit|too many/i.test(msg) && attempt < retries) {
        await sleep(attempt < 2 ? Math.min(3000, waitMs) : waitMs);
        continue;
      }
      throw new Error("batch: " + msg);
    }
    const out = new Array(calls.length);
    for (const r of j) out[r.id] = r.error ? { error: r.error } : r.result;
    if (out.some((r) => r && r.error && /429|rate limit|too many/i.test(JSON.stringify(r.error))) && attempt < retries) {
      await sleep(attempt < 2 ? Math.min(3000, waitMs) : waitMs);
      continue;
    }
    return out;
  }
}
