// One day's count of open approvals at one block, computed the way AllowraLedger expects it.
//
//   1. candidates: every (token, owner, spender, via) pair seen in an Approval / Permit2 event of a tracked token
//   2. values at the snapshot block B, through Multicall3: allowance, balanceOf, Permit2 allowance (amount, expiration)
//   3. leaves: the pairs open at B (allowance > 0; Permit2: amount > 0 and not expired at B's timestamp), sorted by key
//   4. root (src/lib/ledgerTree.mjs), per-spender totals in dollars from Chainlink feeds read at B
//   5. spender facts at B for the largest spenders: code size, ERC-1967 implementation / admin / beacon, admin has code?
//
// "Dollars that could be pulled" for one pair = min(allowance, balance) (Permit2: min(amount, the owner's ERC-20 allowance to
// Permit2, balance)) x price. Stock tokens are priced per share: raw amount x uiMultiplier / 1e18 x feed price. Tokens without
// a feed are counted in pairs and wallets but add $0, and the day file says how many.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { decodeAbiParameters } from "viem";
import { rpc, blockHex } from "./lib/rpc.mjs";
import { multicall } from "./lib/multicall.mjs";
import { buildLevels, leafHash, pairKey, rootOf } from "../src/lib/ledgerTree.mjs";
import { pairSlots } from "../src/lib/slots.mjs";

export const PERMIT2 = "0x000000000022d473030f116ddee9f6b43ac78ba3";
export const WETH = "0x0bd7d308f8e1639fab988df18a8011f41eacad73";
export const USDG = "0x5fc5360d0400a0fd4f2af552add042d716f1d168";
const ETH_USD = "0x78f3556b67e17df817d51ef5a990cdaf09e8d3a9";
const IMPL_SLOT = "0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc";
const ADMIN_SLOT = "0xb53127684a568b3173ae13b9f8a6016e243e63b6e8ee1178d6a717850b5d6103";
const BEACON_SLOT = "0xa3f0ad74e5423aebfd80d3ef4346578335a9a72aeaee59ff6cb3582b35133d50";
const word = (a) => a.slice(2).toLowerCase().padStart(64, "0");
const SEL = { allowance: "0xdd62ed3e", balanceOf: "0x70a08231", p2allowance: "0x927da105", latestRoundData: "0xfeaf968c", description: "0x7284e416", uiMultiplier: "0xa60bf13d" };
const MAX_UINT = (1n << 256n) - 1n;

/** Storage slots the ledger checks for a pair (same as AllowraLedger.slotsOf). */
export function slotsOf(scopeByAddr, p) {
  return pairSlots(scopeByAddr.get(p.token)?.kind ?? "stock", p);
}

function feedFor(token, feeds) {
  const want = token.kind === "weth" ? ["ETH / USD"] : token.kind === "usdg" ? ["USDG / USD"] : [`Robinhood ${token.symbol} / USD`, `Robinhood ${token.symbol}-USD`, `${token.symbol} / USD`];
  for (const w of want) {
    const f = feeds.find((x) => x.name === w);
    if (f) return f;
  }
  return null;
}

/**
 * @param {{ scope: any[], pairs: string[], block: number, day?: number, version?: number, feeds: any[], log?: (s:string)=>void, factsTop?: number }} o
 */
export async function computeDay(o) {
  const log = o.log ?? ((s) => process.stderr.write(s + "\n"));
  const B = blockHex(o.block);
  const header = await rpc("eth_getBlockByNumber", [B, false]);
  const timestamp = Number(BigInt(header.timestamp));
  const day = o.day ?? Math.floor(timestamp / 86400);
  const version = o.version ?? 1;
  const scopeByAddr = new Map(o.scope.map((t) => [t.address, t]));
  const pairs = o.pairs.map((s) => {
    const [token, owner, spender, via] = s.split("|");
    return { token, owner, spender, via: Number(via) };
  }).filter((p) => scopeByAddr.has(p.token));
  log(`snapshot block ${o.block} (${new Date(timestamp * 1000).toISOString()}), ${pairs.length} candidate pairs`);

  // ---- values at B
  const balKeys = new Map(); // token|owner -> index
  const erc20Keys = new Map(); // token|owner|spender -> index (allowance)
  const p2Keys = new Map();
  const calls = [];
  const need = (map, k, call) => {
    if (!map.has(k)) {
      map.set(k, calls.length);
      calls.push(call);
    }
  };
  for (const p of pairs) {
    need(balKeys, `${p.token}|${p.owner}`, { to: p.token, data: SEL.balanceOf + word(p.owner) });
    if (p.via === 0) need(erc20Keys, `${p.token}|${p.owner}|${p.spender}`, { to: p.token, data: SEL.allowance + word(p.owner) + word(p.spender) });
    else {
      need(p2Keys, `${p.token}|${p.owner}|${p.spender}`, { to: PERMIT2, data: SEL.p2allowance + word(p.owner) + word(p.token) + word(p.spender) });
      need(erc20Keys, `${p.token}|${p.owner}|${PERMIT2}`, { to: p.token, data: SEL.allowance + word(p.owner) + word(PERMIT2) });
    }
  }
  // prices and multipliers at B
  const priced = [];
  for (const t of o.scope) {
    const f = feedFor(t, o.feeds);
    const entry = { token: t, feed: f, i: calls.length };
    calls.push({ to: f ? f.proxy : ETH_USD, data: SEL.latestRoundData }, { to: f ? f.proxy : ETH_USD, data: SEL.description }, { to: t.address, data: SEL.uiMultiplier });
    priced.push(entry);
  }
  const t0 = Date.now();
  const res = await multicall(calls, B);
  log(`  ${calls.length} reads at block ${o.block} in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  const num = (r) => (r && r.success && r.returnData.length >= 66 ? BigInt(r.returnData.slice(0, 66)) : null);
  if (res.some((r) => !r)) throw new Error("multicall returned holes");

  // ---- token facts (price per raw unit)
  const tokens = [];
  for (const e of priced) {
    const t = e.token;
    let priceE8 = null, roundId = null, updatedAt = null, description = null, multiplier = null;
    if (e.feed) {
      const rd = res[e.i];
      if (rd.success && rd.returnData.length >= 2 + 64 * 5) {
        const [rid, answer, , upd] = decodeAbiParameters([{ type: "uint80" }, { type: "int256" }, { type: "uint256" }, { type: "uint256" }, { type: "uint80" }], rd.returnData);
        // feeds with 8 decimals only (all candidates are); anything else is left unpriced
        if (e.feed.decimals === 8 && answer > 0n) {
          priceE8 = answer.toString();
          roundId = rid.toString();
          updatedAt = Number(upd);
        }
      }
      const ds = res[e.i + 1];
      if (ds.success) {
        try {
          [description] = decodeAbiParameters([{ type: "string" }], ds.returnData);
        } catch {
          description = null;
        }
      }
    }
    if (t.kind === "stock") {
      const m = num(res[e.i + 2]);
      multiplier = m === null ? null : m.toString();
    }
    tokens.push({
      address: t.address, symbol: t.symbol, name: t.name, decimals: t.decimals, kind: t.kind,
      feed: e.feed ? e.feed.proxy : null, feedName: e.feed ? e.feed.name : null, feedDescription: description,
      priceE8, roundId, updatedAt, ageSec: updatedAt ? timestamp - updatedAt : null, multiplier,
    });
  }
  const tokenIdx = new Map(tokens.map((t, i) => [t.address, i]));
  /** dollars (8 decimals) for a raw amount of token t */
  function usdE8(t, amount) {
    if (!t.priceE8 || amount === 0n) return 0n;
    let units = amount;
    if (t.kind === "stock") {
      if (!t.multiplier) return 0n;
      units = (units * BigInt(t.multiplier)) / 10n ** 18n;
    }
    return (units * BigInt(t.priceE8)) / 10n ** BigInt(t.decimals);
  }

  // ---- leaves
  const leaves = [];
  let noFeed = 0;
  for (const p of pairs) {
    const balance = num(res[balKeys.get(`${p.token}|${p.owner}`)]);
    if (balance === null) continue;
    let allowance, expiration = 0n, effective;
    if (p.via === 0) {
      allowance = num(res[erc20Keys.get(`${p.token}|${p.owner}|${p.spender}`)]);
      if (allowance === null || allowance === 0n) continue;
      effective = allowance < balance ? allowance : balance;
    } else {
      const r = res[p2Keys.get(`${p.token}|${p.owner}|${p.spender}`)];
      if (!r.success) continue;
      const [amount, exp] = decodeAbiParameters([{ type: "uint160" }, { type: "uint48" }, { type: "uint48" }], r.returnData);
      allowance = amount;
      expiration = BigInt(exp);
      if (allowance === 0n || expiration < BigInt(timestamp)) continue;
      const toPermit2 = num(res[erc20Keys.get(`${p.token}|${p.owner}|${PERMIT2}`)]) ?? 0n;
      effective = [allowance, toPermit2, balance].reduce((a, b) => (a < b ? a : b));
    }
    const t = tokens[tokenIdx.get(p.token)];
    const usd = usdE8(t, effective);
    if (!t.priceE8 && effective > 0n) noFeed++;
    leaves.push({ ...p, allowance, expiration, balance, effective, usdE8: usd, key: pairKey(p) });
  }
  leaves.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  for (let i = 1; i < leaves.length; i++) if (leaves[i].key === leaves[i - 1].key) throw new Error("repeated key");
  const hashes = leaves.map((l) => leafHash(day, version, l));
  const levels = leaves.length ? buildLevels(hashes) : null;
  const root = levels ? rootOf(levels) : null;
  log(`  ${leaves.length} open pairs, root ${root}`);

  // ---- per spender
  const by = new Map();
  for (const l of leaves) {
    let s = by.get(l.spender);
    if (!s) by.set(l.spender, (s = { spender: l.spender, owners: new Set(), pairs: 0, usdE8: 0n, maxPairs: 0, tokens: new Map(), permit2: 0 }));
    s.owners.add(l.owner);
    s.pairs++;
    s.usdE8 += l.usdE8;
    if (l.via === 1) s.permit2++;
    if (l.allowance >= MAX_UINT / 2n || (l.via === 1 && l.allowance >= (1n << 159n))) s.maxPairs++;
    const tk = s.tokens.get(l.token) ?? { token: l.token, pairs: 0, effective: 0n, usdE8: 0n };
    tk.pairs++;
    tk.effective += l.effective;
    tk.usdE8 += l.usdE8;
    s.tokens.set(l.token, tk);
  }
  const spenders = [...by.values()]
    .map((s) => ({
      spender: s.spender, wallets: s.owners.size, pairs: s.pairs, unlimitedPairs: s.maxPairs, permit2Pairs: s.permit2, usdE8: s.usdE8.toString(),
      tokens: [...s.tokens.values()].sort((a, b) => (b.usdE8 > a.usdE8 ? 1 : b.usdE8 < a.usdE8 ? -1 : b.pairs - a.pairs)).map((t) => ({ t: tokenIdx.get(t.token), pairs: t.pairs, effective: t.effective.toString(), usdE8: t.usdE8.toString() })),
      _usd: s.usdE8,
    }))
    .sort((a, b) => (b._usd > a._usd ? 1 : b._usd < a._usd ? -1 : b.pairs - a.pairs));
  spenders.forEach((s) => delete s._usd);

  // ---- spender facts at B (largest first)
  const factsTop = o.factsTop ?? 60;
  for (const s of spenders.slice(0, factsTop)) {
    const code = await rpc("eth_getCode", [s.spender, B]).catch(() => null);
    const slot = async (k) => {
      const v = await rpc("eth_getStorageAt", [s.spender, k, B]).catch(() => null);
      return v && BigInt(v) !== 0n ? "0x" + v.slice(-40) : null;
    };
    const facts = { codeSize: code ? (code.length - 2) / 2 : null, implementation: null, admin: null, beacon: null, adminHasCode: null, name: null };
    if (facts.codeSize) {
      // the contract's own name(), when it has one (never a guessed label)
      const nm = await rpc("eth_call", [{ to: s.spender, data: "0x06fdde03" }, B]).catch(() => null);
      if (nm && nm.length >= 130) {
        try {
          const [n] = decodeAbiParameters([{ type: "string" }], nm);
          if (/^[\x20-\x7e]{1,48}$/.test(n)) facts.name = n;
        } catch {
          // not a string
        }
      }
      facts.implementation = await slot(IMPL_SLOT);
      facts.admin = await slot(ADMIN_SLOT);
      facts.beacon = await slot(BEACON_SLOT);
      if (facts.admin) {
        const ac = await rpc("eth_getCode", [facts.admin, B]).catch(() => null);
        facts.adminHasCode = ac ? ac.length > 2 : null;
      }
    }
    s.facts = facts;
  }

  const totals = {
    pairs: leaves.length,
    wallets: new Set(leaves.map((l) => l.owner)).size,
    spenders: spenders.length,
    usdE8: leaves.reduce((a, l) => a + l.usdE8, 0n).toString(),
    unpricedPairs: noFeed,
    candidates: pairs.length,
  };
  const body = {
    format: "allowra-day-1",
    day, version,
    snapshot: { block: o.block, hash: header.hash, timestamp, stateRoot: header.stateRoot },
    tokens,
    leaves: leaves.map((l) => ({ t: tokenIdx.get(l.token), o: l.owner, s: l.spender, v: l.via, a: l.allowance.toString(), e: l.expiration.toString(), b: l.balance.toString(), x: l.effective.toString(), u: l.usdE8.toString() })),
    root, leafCount: leaves.length, totals, spenders,
    index: o.coverage ?? null,
  };
  const canonical = JSON.stringify(body);
  const sha256 = "0x" + createHash("sha256").update(canonical).digest("hex");
  return { body, canonical, sha256, levels, header, scopeByAddr };
}

/** Top spenders as AllowraLedger.SpenderTotal structs (max 32). */
export function topTotals(body, n = 32) {
  return body.spenders.slice(0, n).map((s) => ({ spender: s.spender, wallets: s.wallets, pairs: s.pairs, usdE8: BigInt(s.usdE8) }));
}

export function loadFeeds() {
  return JSON.parse(readFileSync(new URL("./chainlink-feeds-4663.json", import.meta.url), "utf8")).feeds;
}
