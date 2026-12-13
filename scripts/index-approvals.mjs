#!/usr/bin/env node
// Candidate approval pairs of the tracked tokens, from the chain's own events (official RPC, address-filtered getLogs,
// paced, resumable):
//   ERC-20 Approval(owner, spender, value) of every scope token        -> (token, owner, spender, via 0)
//   Permit2 Approval(owner, token, spender, amount, expiration) and
//   Permit2 Permit(owner, token, spender, amount, expiration, nonce)   -> (token, owner, spender, via 1) for scope tokens
// A pair seen once stays a candidate forever; its current value is read at the snapshot block (a zero allowance simply
// produces no leaf). Writes ../referensi/index-cache/pairs.json (+ progress).   node scripts/index-approvals.mjs
import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { keccak256 } from "viem";
import { paced, eachLogs } from "./rhlogs.mjs";

export const PERMIT2 = "0x000000000022d473030f116ddee9f6b43ac78ba3";
const APPROVAL = "0x8c5be1e5ebec7d5bd14f71427d1e84f3dd0314c0f7b2291e5b200ac8c7c3b925";
const P2_APPROVAL = keccak256(new TextEncoder().encode("Approval(address,address,address,uint160,uint48)"));
const P2_PERMIT = keccak256(new TextEncoder().encode("Permit(address,address,address,uint160,uint48,uint48)"));
const dir = process.env.INDEX_CACHE_DIR ? process.env.INDEX_CACHE_DIR.replace(/\/?$/, "/") : fileURLToPath(new URL("../../referensi/index-cache/", import.meta.url));
mkdirSync(dir, { recursive: true });
export const WETH = "0x0bd7d308f8e1639fab988df18a8011f41eacad73", USDG = "0x5fc5360d0400a0fd4f2af552add042d716f1d168";

export function loadScope() {
  const s = JSON.parse(readFileSync(dir + "scope.json", "utf8"));
  // Every token the factory deployed with the proxy code is in the contract's scope, minted or not (an approval can exist
  // before any supply).
  const stocks = s.tokens.filter((t) => t.codehash === "0x6c1fdd40002dcb440c7fff6a84171404d279ccb057803b65826f7546acd65630" && t.factoryOk).map((t) => ({ address: t.address, symbol: t.symbol, name: t.name, decimals: t.decimals, kind: "stock", uid: t.uid }));
  return [...stocks, { address: USDG, symbol: "USDG", name: "Global Dollar", decimals: 6, kind: "usdg" }, { address: WETH, symbol: "WETH", name: "Wrapped Ether", decimals: 18, kind: "weth" }];
}

const addr = (topic) => "0x" + topic.slice(26).toLowerCase();

// The official RPC allows 10M-block windows only with one address and one value per topic position (100k blocks for lists),
// so every (address, event, token) is its own target, read from the token's creation block, progress saved per target:
//   erc20:<token>             Approval of the token
//   p2a:<token> / p2p:<token> Permit2 Approval / Permit with topic2 = token
// Order: USDG and WETH first (both kinds), then the stock tokens' ERC-20 approvals, then their Permit2 events.
export function targetList(scope) {
  const stocks = scope.filter((t) => t.kind === "stock").map((t) => t.address);
  const first = [USDG, WETH];
  return [
    ...first.flatMap((a) => [`erc20:${a}`, `p2a:${a}`, `p2p:${a}`]),
    ...stocks.map((a) => `erc20:${a}`),
    ...stocks.flatMap((a) => [`p2a:${a}`, `p2p:${a}`]),
  ];
}

const word = (a) => "0x" + a.slice(2).padStart(64, "0");

// Each target keeps one contiguous covered range [lo, hi]. A run first brings every target up to the head, then deepens all
// targets together in passes (last 2M blocks, 10M, 40M, everything), so a partial index always covers the most recent
// approvals of every token rather than the full history of a few. pairs.json reports the coverage per target.
const DEPTHS = [2_000_000, 10_000_000, 40_000_000, Infinity];

export async function indexPairs({ to, maxSeconds = Infinity } = {}) {
  const started = Date.now();
  const scope = loadScope();
  const created = new Map(JSON.parse(readFileSync(dir + "scope.json", "utf8")).tokens.map((t) => [t.address, t.block]));
  const file = dir + "pairs.json";
  const st = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : { range: {}, pairs: [], events: 0 };
  st.range ??= {};
  delete st.done;
  const set = new Set(st.pairs);
  const head = to ?? parseInt(await paced("eth_blockNumber", []), 16);
  const targets = targetList(scope);
  const floor = (t) => Math.max(0, created.get(t.split(":")[1]) ?? 0);
  const coverage = () => {
    let full = 0, blocks = 0, need = 0;
    for (const t of targets) {
      const r = st.range[t];
      need += head - floor(t) + 1;
      if (!r) continue;
      blocks += Math.min(r[1], head) - r[0] + 1;
      if (r[0] <= floor(t) && r[1] >= head) full++;
    }
    return { targets: targets.length, complete: full, blockShare: need ? blocks / need : 0, head };
  };
  const save = () => writeFileSync(file, JSON.stringify({ ...st, coverage: coverage(), readAt: new Date().toISOString(), pairs: [...set].sort() }));
  const out = () => (Date.now() - started) / 1000 > maxSeconds;

  async function read(target, lo, hi) {
    const [kind, token] = target.split(":");
    const filter = kind === "erc20" ? { address: token, topics: [APPROVAL] } : { address: PERMIT2, topics: [kind === "p2a" ? P2_APPROVAL : P2_PERMIT, null, word(token)] };
    let got = 0;
    await eachLogs(filter, lo, hi, (logs, a, b) => {
      if (process.env.INDEX_VERBOSE) process.stderr.write(`    ${target.slice(0, 16)} ${a}-${b}: ${logs.length}\n`);
      for (const l of logs) {
        if (kind === "erc20") {
          if (l.topics.length >= 3) set.add(`${token}|${addr(l.topics[1])}|${addr(l.topics[2])}|0`);
        } else set.add(`${token}|${addr(l.topics[1])}|${addr(l.topics[3])}|1`);
      }
      got += logs.length;
    });
    st.events = (st.events ?? 0) + got;
    return got;
  }

  // 1. bring covered targets up to the head
  for (const t of targets) {
    if (out()) break;
    const r = st.range[t];
    if (!r || r[1] >= head) continue;
    await read(t, r[1] + 1, head);
    r[1] = head;
    save();
  }
  // 2. deepen in passes
  for (const depth of DEPTHS) {
    for (const [n, t] of targets.entries()) {
      if (out()) break;
      const want = Math.max(floor(t), depth === Infinity ? 0 : head - depth);
      const r = st.range[t];
      const lo = r ? r[0] : head + 1;
      if (lo <= want) continue;
      const got = await read(t, want, lo - 1);
      st.range[t] = [want, r ? r[1] : head];
      process.stderr.write(`  pass ${depth === Infinity ? "all" : depth / 1e6 + "M"} ${n + 1}/${targets.length} ${t} ${want}-${lo - 1}: ${got} events (pairs ${set.size})\n`);
      save();
    }
  }
  st.lastBlock = head;
  save();
  return { lastBlock: head, events: st.events, pairs: [...set].sort(), scope, coverage: coverage() };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const r = await indexPairs();
  console.log(`pairs ${r.pairs.length} to block ${r.lastBlock}, events read ${r.events}`);
}
