#!/usr/bin/env node
// ALLOWRA keeper: one day's snapshot, from candidate pairs to a published root.
//
//   node keeper/run.mjs --dry-run         read mainnet, write the day file, send nothing (no key needed)
//   node keeper/run.mjs                   same, then anchor + publishDay + drawSample + proveSample with the publisher key
//
// Order (the contract's windows decide it): pick block B = head - 2 -> anchor(B) right away (ArbSys keeps 256 block hashes,
// about 25 s on this chain) -> read every candidate at B -> leaves, root, totals -> publishDay -> wait one block ->
// drawSample -> fetch eth_getProof at B for the 16 drawn leaves and proveSample each. The official RPC serves proofs only for
// recent blocks (measured 14 Dec 2026: head-100 works, head-300 does not, so about 20-30 s), while reading every candidate
// takes longer than that. So the keeper fetches, in ONE batch right after choosing B, the proofs of the previous day's
// largest spender's pairs (still open pairs get a proof for the site's in-browser leaf check). The 16 drawn leaves are only
// known after publication, so their proofs need a node that keeps recent state longer (ALLOWRA_RPC_URL). A drawn leaf left
// unproven is shown as such on /evidence; nothing else in the contract depends on it.
//
// Env (names only; values are the owner's):
//   ALLOWRA_KEEPER_KEY_FILE   path to a file holding the publisher's private key (0x + 64 hex). Never the key itself.
//   ALLOWRA_LEDGER            AllowraLedger address (0x + 40 hex). Defaults to src/config/contracts.ts DEPLOYED.ledger.
//   ALLOWRA_RPC_URL           optional JSON-RPC URL (an archive node makes late challenges and sample proofs possible).
//   ALLOWRA_DAYS_DIR          optional output directory; default data/days next to this script's project.
//   INDEX_CACHE_DIR           optional; where scope.json / pairs.json live (default ../referensi/index-cache).
// Before each run the keeper extends pairs.json with the new Approval / Permit2 events since its last block.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import { encodeFunctionData, decodeFunctionResult, keccak256 } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { rpc, rpcBatch, blockHex } from "./lib/rpc.mjs";
import { gunzipSync } from "node:zlib";
import { readdirSync } from "node:fs";
import { computeDay, loadFeeds, slotsOf, topTotals, PERMIT2 } from "./snapshot.mjs";
import { headerRlp } from "../src/lib/header.mjs";
import { proofOf } from "../src/lib/ledgerTree.mjs";
import { verifyStateProof } from "../src/lib/mpt.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..");
const DRY = process.argv.includes("--dry-run");
const SKIP_INDEX = process.argv.includes("--no-index");
const abi = JSON.parse(readFileSync(join(root, "src", "lib", "contracts", "ledger-abi.json"), "utf8"));
const log = (s) => process.stderr.write(s + "\n");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function ledgerAddress() {
  if (process.env.ALLOWRA_LEDGER) return process.env.ALLOWRA_LEDGER.toLowerCase();
  const m = /ledger: "(0x[0-9a-fA-F]{40})"/.exec(readFileSync(join(root, "src", "config", "contracts.ts"), "utf8"));
  return m ? m[1].toLowerCase() : "";
}

function loadKey() {
  const f = process.env.ALLOWRA_KEEPER_KEY_FILE;
  if (!f) throw new Error("ALLOWRA_KEEPER_KEY_FILE is not set (path to a file with the publisher key). Use --dry-run to only read.");
  const k = readFileSync(f, "utf8").trim();
  if (!/^0x[0-9a-fA-F]{64}$/.test(k)) throw new Error("the key file must hold 0x + 64 hex characters");
  return privateKeyToAccount(k);
}

async function send(account, to, data, label) {
  const [nonce, gasPrice, chainIdHex] = await Promise.all([
    rpc("eth_getTransactionCount", [account.address, "pending"]),
    rpc("eth_gasPrice", []),
    rpc("eth_chainId", []),
  ]);
  const est = BigInt(await rpc("eth_estimateGas", [{ from: account.address, to, data }]));
  const gas = (est * 13n) / 10n;
  const maxFee = BigInt(gasPrice) * 2n;
  const tx = { type: "eip1559", chainId: Number(chainIdHex), nonce: Number(nonce), to, data, gas, maxFeePerGas: maxFee, maxPriorityFeePerGas: 0n };
  const signed = await account.signTransaction(tx);
  const hash = await rpc("eth_sendRawTransaction", [signed]);
  log(`  ${label}: sent ${hash}`);
  for (let i = 0; i < 120; i++) {
    const r = await rpc("eth_getTransactionReceipt", [hash]);
    if (r) {
      if (r.status !== "0x1") throw new Error(`${label} reverted in ${hash}`);
      log(`  ${label}: mined in block ${BigInt(r.blockNumber)}, gas ${BigInt(r.gasUsed)}`);
      return { hash, receipt: r };
    }
    await sleep(500);
  }
  throw new Error(`${label}: no receipt after 60 s (${hash})`);
}

const call = async (to, fn, args, block = "latest") =>
  decodeFunctionResult({ abi, functionName: fn, data: await rpc("eth_call", [{ to, data: encodeFunctionData({ abi, functionName: fn, args }) }, block]) });

async function proofsFor(day, idxs, block, scopeByAddr) {
  const out = {};
  const B = blockHex(block);
  for (const i of idxs) {
    const l = day.leaves[i];
    const token = day.tokens[l.t].address;
    const p = { token, owner: l.o, spender: l.s, via: l.v };
    const { allowanceSlot, balanceSlot } = slotsOf(scopeByAddr, p);
    try {
      if (l.v === 0) {
        const r = await rpc("eth_getProof", [token, [allowanceSlot, balanceSlot], B]);
        out[i] = { tokenAccount: r.accountProof, permit2Account: [], allowanceSlot: r.storageProof[0].proof, balanceSlot: r.storageProof[1].proof };
      } else {
        const r = await rpc("eth_getProof", [token, [balanceSlot], B]);
        const q = await rpc("eth_getProof", [PERMIT2, [allowanceSlot], B]);
        out[i] = { tokenAccount: r.accountProof, permit2Account: q.accountProof, allowanceSlot: q.storageProof[0].proof, balanceSlot: r.storageProof[0].proof };
      }
      // check before shipping: the proof must give the values the leaf claims
      const ok = verifyStateProof(day.snapshot.stateRoot, { token, via: l.v, allowanceSlot, balanceSlot, proof: out[i] });
      const want = { allowance: BigInt(l.a), balance: BigInt(l.b) };
      if (ok.allowanceWord === null || ok.balance !== want.balance || (l.v === 0 ? ok.allowanceWord !== want.allowance : (ok.allowanceWord & ((1n << 160n) - 1n)) !== want.allowance)) {
        log(`  proof for leaf ${i} does not match the leaf; dropped`);
        delete out[i];
      }
    } catch (e) {
      log(`  no proof for leaf ${i}: ${String(e.message ?? e).slice(0, 140)}`);
      break; // the state window has passed; later ones fail too
    }
  }
  return out;
}

/** The previous day's largest spender's pairs (up to 24), read from the newest day file in the output directory. */
function previousTopPairs(outDir) {
  try {
    const files = readdirSync(outDir).filter((f) => /^\d+\.json\.gz$/.test(f)).sort();
    if (!files.length) return [];
    const d = JSON.parse(gunzipSync(readFileSync(join(outDir, files[files.length - 1]))).toString("utf8"));
    const top = d.spenders?.[0]?.spender;
    return d.leaves.filter((l) => l.s === top).slice(0, 24).map((l) => ({ token: d.tokens[l.t].address, owner: l.o, spender: l.s, via: l.v, kind: d.tokens[l.t].kind }));
  } catch {
    return [];
  }
}

/** eth_getProof for a list of pairs at block B in one HTTP request; results keyed by "token|owner|spender|via". */
async function prefetchProofs(pairs, block, scopeByAddr) {
  const B = blockHex(block);
  const calls = [];
  const plan = [];
  for (const p of pairs) {
    const { allowanceSlot, balanceSlot } = slotsOf(scopeByAddr, p);
    if (p.via === 0) {
      plan.push({ p, a: calls.length, allowanceSlot, balanceSlot });
      calls.push({ method: "eth_getProof", params: [p.token, [allowanceSlot, balanceSlot], B] });
    } else {
      plan.push({ p, a: calls.length, b: calls.length + 1, allowanceSlot, balanceSlot });
      calls.push({ method: "eth_getProof", params: [p.token, [balanceSlot], B] }, { method: "eth_getProof", params: [PERMIT2, [allowanceSlot], B] });
    }
  }
  const out = new Map();
  if (!calls.length) return out;
  // recent state lasts seconds here: retry a rate-limited batch quickly and only a few times
  const res = await rpcBatch(calls, { retries: 8, waitMs: 1500 }).catch((e) => (log(`  proof prefetch failed: ${String(e.message ?? e).slice(0, 120)}`), []));
  for (const x of plan) {
    const r = res[x.a];
    if (!r || r.error) continue;
    const key = `${x.p.token}|${x.p.owner}|${x.p.spender}|${x.p.via}`;
    if (x.p.via === 0) out.set(key, { tokenAccount: r.accountProof, permit2Account: [], allowanceSlot: r.storageProof[0].proof, balanceSlot: r.storageProof[1].proof });
    else {
      const q = res[x.b];
      if (!q || q.error) continue;
      out.set(key, { tokenAccount: r.accountProof, permit2Account: q.accountProof, allowanceSlot: q.storageProof[0].proof, balanceSlot: r.storageProof[0].proof });
    }
  }
  return out;
}

async function main() {
  const cacheDir = process.env.INDEX_CACHE_DIR ? process.env.INDEX_CACHE_DIR : join(root, "..", "referensi", "index-cache");
  process.env.INDEX_CACHE_DIR = cacheDir;
  const { indexPairs, loadScope } = await import("../scripts/index-approvals.mjs");
  let pairs, coverage;
  if (!SKIP_INDEX) {
    log("indexing new approval events…");
    ({ pairs, coverage } = await indexPairs({ maxSeconds: Number(process.env.INDEX_MAX_SECONDS ?? Infinity) }));
  } else ({ pairs, coverage } = JSON.parse(readFileSync(join(cacheDir, "pairs.json"), "utf8")));
  const scope = loadScope();

  const ledger = ledgerAddress();
  const account = DRY ? null : loadKey();
  if (!DRY && !ledger) throw new Error("no ledger address (ALLOWRA_LEDGER or DEPLOYED.ledger)");

  const outDir = process.env.ALLOWRA_DAYS_DIR || join(root, "data", "days");
  const prevPairs = previousTopPairs(outDir);
  const head = Number(BigInt(await rpc("eth_blockNumber", [])));
  const block = head - 2;
  const scopeByAddrEarly = new Map(scope.map((t) => [t.address.toLowerCase(), t]));
  const early = await prefetchProofs(prevPairs, block, scopeByAddrEarly);
  log(`  ${early.size} of ${prevPairs.length} proofs fetched right away at block ${block}`);
  let anchorTx = null;
  if (!DRY) anchorTx = (await send(account, ledger, encodeFunctionData({ abi, functionName: "anchor", args: [BigInt(block)] }), "anchor")).hash;

  const res = await computeDay({ scope, pairs, block, feeds: loadFeeds(), log, coverage });
  const { body, sha256 } = res;
  if (!body.root) throw new Error("no open pairs at this block; nothing to publish");
  const header = headerRlp(res.header);
  if (keccak256(header) !== res.header.hash) throw new Error("header encoding does not reproduce the block hash");

  let version = 1;
  if (!DRY) {
    const v = Number(await call(ledger, "versionOf", [body.day]));
    if (v !== 0) {
      log(`day ${body.day} already has version ${v}; republishing is allowed only after a fault, so this run stops`);
      return;
    }
  }
  const file = { ...body, sha256, chain: { mode: DRY ? "dry-run" : "published", anchorTx } };
  let sample = [];
  if (!DRY) {
    const t = body.totals;
    const pub = await send(
      account, ledger,
      encodeFunctionData({ abi, functionName: "publishDay", args: [body.day, header, body.root, body.leafCount, sha256, BigInt(t.usdE8), t.wallets, t.spenders, topTotals(body)] }),
      "publishDay",
    );
    file.chain.publishTx = pub.hash;
    await sleep(1500);
    const dr = await send(account, ledger, encodeFunctionData({ abi, functionName: "drawSample", args: [body.day] }), "drawSample");
    file.chain.drawTx = dr.hash;
    for (let k = 0; k < 16; k++) sample.push(Number(await call(ledger, "sampleIndex", [body.day, BigInt(k)])));
    file.chain.sample = sample;
  } else {
    // dry run: the same rule the contract uses, seeded from a block after the snapshot, so the day file shows real proofs
    const seedBlock = await rpc("eth_getBlockByNumber", [blockHex(block + 1), false]);
    const { encodeAbiParameters } = await import("viem");
    for (let k = 0; k < 16; k++) sample.push(Number(BigInt(keccak256(encodeAbiParameters([{ type: "bytes32" }, { type: "uint256" }], [seedBlock.hash, BigInt(k)]))) % BigInt(body.leafCount)));
    file.chain.sampleSeed = seedBlock.hash;
    file.chain.sample = sample;
  }
  // proofs: the sample first, then the largest spender's leaves (for the site's in-browser checks)
  const top = body.spenders[0]?.spender;
  const extra = top ? body.leaves.map((l, i) => (l.s === top ? i : -1)).filter((i) => i >= 0).slice(0, 24) : [];
  const want = [...new Set([...sample, ...extra])];
  file.proofs = {};
  // proofs fetched right after choosing B: keep the ones whose pair is a leaf and whose values match it
  body.leaves.forEach((l, i) => {
    const pr = early.get(`${body.tokens[l.t].address}|${l.o}|${l.s}|${l.v}`);
    if (!pr) return;
    const { allowanceSlot, balanceSlot } = slotsOf(res.scopeByAddr, { token: body.tokens[l.t].address, owner: l.o, spender: l.s, via: l.v });
    try {
      const ok = verifyStateProof(body.snapshot.stateRoot, { token: body.tokens[l.t].address, via: l.v, allowanceSlot, balanceSlot, proof: pr });
      const aw = l.v === 0 ? ok.allowanceWord : ok.allowanceWord === null ? null : ok.allowanceWord & ((1n << 160n) - 1n);
      if (aw === BigInt(l.a) && ok.balance === BigInt(l.b)) file.proofs[i] = pr;
    } catch {
      /* a proof that does not verify is not shipped */
    }
  });
  const late = await proofsFor(body, want.filter((i) => !file.proofs[i]), block, res.scopeByAddr);
  Object.assign(file.proofs, late);
  file.proofNote = `Storage proofs at block ${block} fetched by the keeper within the RPC's recent-state window.`;
  if (!DRY) {
    let k = 0;
    for (const i of sample) {
      const p = file.proofs[i];
      if (!p) break;
      const l = body.leaves[i];
      const pair = { token: body.tokens[l.t].address, owner: l.o, spender: l.s, via: l.v, allowance: BigInt(l.a), expiration: BigInt(l.e), balance: BigInt(l.b) };
      try {
        await send(account, ledger, encodeFunctionData({ abi, functionName: "proveSample", args: [body.day, BigInt(k), pair, proofOf(res.levels, i), p] }), `proveSample ${k}`);
      } catch (e) {
        log(`  proveSample ${k}: ${String(e.message ?? e).slice(0, 140)}`);
      }
      k++;
    }
  }

  mkdirSync(outDir, { recursive: true });
  const gz = gzipSync(JSON.stringify(file), { level: 9 });
  const out = join(outDir, `${body.day}.json.gz`);
  if (existsSync(out) && DRY && !process.argv.includes("--overwrite")) {
    log(`${out} exists; pass --overwrite to replace a dry-run file`);
  } else writeFileSync(out, gz);
  log(`day ${body.day}: ${body.leafCount} leaves, ${body.totals.spenders} spenders, $${(Number(BigInt(body.totals.usdE8)) / 1e8).toFixed(2)}, sha256 ${sha256}, ${Object.keys(file.proofs).length} proofs -> ${out} (${(gz.length / 1024).toFixed(0)} KB)`);
  log(`file sha256 of the gz: ${createHash("sha256").update(gz).digest("hex")}`);
}

main().catch((e) => {
  log(String(e.stack ?? e));
  process.exit(1);
});
