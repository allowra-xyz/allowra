#!/usr/bin/env node
// Local end-to-end world on anvil (chain id 4663, port 7241): test tokens with the real storage layouts, Permit2 code at its
// real address, Multicall3, price feeds, an ArbSys stand-in at 0x64, approvals from four wallets to three spenders (one of
// them an upgradeable proxy with an EOA admin), AllowraLedger deployed with the local parameters, and one day counted by the
// keeper's own code (keeper/snapshot.mjs), written to a day directory and published on the local ledger.
//   anvil --port 7241 --chain-id 4663 &
//   node scripts/e2e-setup.mjs <days-dir> > e2e.json
// Uses anvil's public development keys only.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { createPublicClient, createWalletClient, http, maxUint256, pad, numberToHex, keccak256, encodeFunctionData } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { headerRlp } from "../src/lib/header.mjs";

const RPC = process.env.ANVIL_URL ?? "http://127.0.0.1:7241";
process.env.ALLOWRA_RPC_URL = RPC;
process.env.PACE_MS = "0";
const { computeDay, topTotals } = await import("../keeper/snapshot.mjs");
const { proofOf } = await import("../src/lib/ledgerTree.mjs");
const daysDir = process.argv[2];
if (!daysDir) throw new Error("usage: e2e-setup.mjs <days-dir>");
mkdirSync(daysDir, { recursive: true });

const art = (f, n) => JSON.parse(readFileSync(new URL(`../contracts/out/${f}/${n}.json`, import.meta.url), "utf8"));
const chain = { id: 4663, name: "anvil", nativeCurrency: { name: "ETH", symbol: "ETH", decimals: 18 }, rpcUrls: { default: { http: [RPC] } } };
const pub = createPublicClient({ chain, transport: http(RPC) });
const KEYS = ["0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80", "0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d", "0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a", "0x7c852118294e51e653712a81e05800f419141751be58f605c371e15141b007a6", "0x47e179ec197488593b187f80a00eb0da91f1b9d0b13f8733639f19c30a34926a"];
const accts = KEYS.map((k) => privateKeyToAccount(k));
const wallet = (i) => createWalletClient({ chain, transport: http(RPC), account: accts[i] });
const raw = async (method, params) => {
  const r = await fetch(RPC, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) }).then((x) => x.json());
  if (r.error) throw new Error(`${method}: ${r.error.message}`);
  return r.result;
};
const b32 = (n) => pad(numberToHex(n), { size: 32 });
const OZ = "0x52c63247e1f47db19d5ce0460030c497f067ca4cebf71ba98eeadabe20bace00";
const PERMIT2 = "0x000000000022d473030f116ddee9f6b43ac78ba3";
const MC3 = "0xca11bde05977b3631167028862be2a173976ca11";
const IMPL_SLOT = "0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc";
const ADMIN_SLOT = "0xb53127684a568b3173ae13b9f8a6016e243e63b6e8ee1178d6a717850b5d6103";

async function deploy(name, args = [], file = "MockLayoutToken.sol", i = 0) {
  const a = art(file, name);
  const hash = await wallet(i).deployContract({ abi: a.abi, bytecode: a.bytecode.object, args });
  const r = await pub.waitForTransactionReceipt({ hash });
  return { address: r.contractAddress.toLowerCase(), abi: a.abi, hash, gasUsed: r.gasUsed, block: Number(r.blockNumber) };
}
async function send(i, c, fn, args) {
  const hash = await wallet(i).writeContract({ address: c.address, abi: c.abi, functionName: fn, args });
  const r = await pub.waitForTransactionReceipt({ hash });
  if (r.status !== "success") throw new Error(`${fn} failed`);
  return r;
}

// Multicall3 and Permit2 code at their real addresses
const mc3Code = JSON.parse(readFileSync(new URL("./e2e/multicall3.json", import.meta.url), "utf8")).code;
await raw("anvil_setCode", [MC3, mc3Code]);
const p2 = await deploy("MockPermit2");
await raw("anvil_setCode", [PERMIT2, await raw("eth_getCode", [p2.address, "latest"])]);
const permit2 = { address: PERMIT2, abi: p2.abi };
// ArbSys stand-in
const arbImpl = await deploy("MockArbSys");
await raw("anvil_setCode", ["0x0000000000000000000000000000000000000064", await raw("eth_getCode", [arbImpl.address, "latest"])]);
const arb = { address: "0x0000000000000000000000000000000000000064", abi: arbImpl.abi };

const stockA = await deploy("MockLayoutToken", [OZ, b32(BigInt(OZ) + 1n), b32(0xa11ce)]);
const stockB = await deploy("MockLayoutToken", [OZ, b32(BigInt(OZ) + 1n), b32(0xb0b)]);
const weth = await deploy("MockLayoutToken", [b32(0x33), b32(0x34), b32(0)]);
const usdg = await deploy("MockLayoutToken", [b32(1), b32(3), b32(0)]);
const factory = await deploy("MockFactory");
await send(0, factory, "set", [b32(0xa11ce), stockA.address]);
await send(0, factory, "set", [b32(0xb0b), stockB.address]);
const feeds = [
  ["Robinhood AAPL / USD", await deploy("MockFeed", [23_000_000_000n, "Robinhood AAPL / USD"])],
  ["Robinhood NVDA / USD", await deploy("MockFeed", [17_500_000_000n, "Robinhood NVDA / USD"])],
  ["USDG / USD", await deploy("MockFeed", [100_000_000n, "USDG / USD"])],
  ["ETH / USD", await deploy("MockFeed", [310_000_000_000n, "ETH / USD"])],
];

const [, o1, o2, o3, o4] = accts.map((a) => a.address.toLowerCase());
// spenders: S1 an upgradeable proxy whose admin is a wallet, S2 plain code, S3 a wallet (no code)
const S1 = "0x5151515151515151515151515151515151515151", S2 = "0x5252525252525252525252525252525252525252", S3 = "0x5353535353535353535353535353535353535353";
await raw("anvil_setCode", [S1, "0x6080604052"]);
await raw("anvil_setStorageAt", [S1, IMPL_SLOT, b32(BigInt("0x7171717171717171717171717171717171717171"))]);
await raw("anvil_setStorageAt", [S1, ADMIN_SLOT, b32(BigInt(o4))]);
await raw("anvil_setCode", [S2, "0x6080604052"]);
for (const [t, o, amt] of [[stockA, o1, 40n * 10n ** 18n], [stockA, o2, 5n * 10n ** 18n], [stockB, o1, 7n * 10n ** 18n], [weth, o3, 3n * 10n ** 18n], [usdg, o2, 1000n * 10n ** 6n], [usdg, o4, 50n * 10n ** 6n]]) await send(0, t, "mint", [o, amt]);
const idx = (o) => [o1, o2, o3, o4].indexOf(o) + 1;
await send(idx(o1), stockA, "approve", [S1, maxUint256]);
await send(idx(o2), stockA, "approve", [S1, 2n * 10n ** 18n]);
await send(idx(o1), stockB, "approve", [S2, 10n ** 30n]);
await send(idx(o3), weth, "approve", [S1, 10n ** 18n]);
await send(idx(o3), weth, "approve", [S2, 5n]);
await send(idx(o3), weth, "approve", [S2, 0n]); // revoked: not a leaf
await send(idx(o2), usdg, "approve", [PERMIT2, maxUint256]);
await send(idx(o4), usdg, "approve", [S3, 123n * 10n ** 6n]);
const now = Number((await pub.getBlock()).timestamp);
await send(idx(o2), permit2, "approve", [usdg.address, S2, 400n * 10n ** 6n, now + 86400 * 30]);
await send(idx(o2), permit2, "approve", [stockA.address, S3, 1n * 10n ** 18n, now - 10]); // expired: not a leaf

// ledger
const codehash = keccak256(await raw("eth_getCode", [stockA.address, "latest"]));
const ledgerArt = art("AllowraLedger.sol", "AllowraLedger");
const publisher = accts[0].address.toLowerCase();
const L = (b, a) => ({ balanceBase: b, allowanceBase: a });
const dHash = await wallet(0).deployContract({
  abi: ledgerArt.abi,
  bytecode: ledgerArt.bytecode.object,
  args: [publisher, PERMIT2, weth.address, usdg.address, factory.address, codehash, L(OZ, b32(BigInt(OZ) + 1n)), L(b32(0x33), b32(0x34)), L(b32(1), b32(3)), b32(1)],
});
const dRc = await pub.waitForTransactionReceipt({ hash: dHash });
const ledger = { address: dRc.contractAddress.toLowerCase(), abi: ledgerArt.abi };

// one day, counted by the keeper's code at block B
await raw("evm_mine", []);
const B = Number(await pub.getBlockNumber());
const blk = await raw("eth_getBlockByNumber", ["0x" + B.toString(16), false]);
await send(0, arb, "setNumber", [BigInt(B + 1)]);
await send(0, arb, "setHash", [BigInt(B), blk.hash]);
const scope = [
  { address: stockA.address, symbol: "AAPL", name: "Apple (local)", decimals: 18, kind: "stock" },
  { address: stockB.address, symbol: "NVDA", name: "NVIDIA (local)", decimals: 18, kind: "stock" },
  { address: usdg.address, symbol: "USDG", name: "USDG (local)", decimals: 6, kind: "usdg" },
  { address: weth.address, symbol: "WETH", name: "Wrapped Ether (local)", decimals: 18, kind: "weth" },
];
const pairs = [
  `${stockA.address}|${o1}|${S1}|0`, `${stockA.address}|${o2}|${S1}|0`, `${stockB.address}|${o1}|${S2}|0`, `${weth.address}|${o3}|${S1}|0`,
  `${weth.address}|${o3}|${S2}|0`, `${usdg.address}|${o2}|${PERMIT2}|0`, `${usdg.address}|${o4}|${S3}|0`, `${usdg.address}|${o2}|${S2}|1`, `${stockA.address}|${o2}|${S3}|1`,
];
const feedList = feeds.map(([name, f]) => ({ name, proxy: f.address, decimals: 8 }));
const res = await computeDay({ scope, pairs, block: B, feeds: feedList, log: (s) => process.stderr.write(s + "\n"), factsTop: 10, coverage: { targets: 12, complete: 12, blockShare: 1, head: B } });
const { body, sha256 } = res;
await send(0, ledger, "anchor", [BigInt(B)]);
const header = headerRlp(blk);
const t = body.totals;
const pubRc = await send(0, ledger, "publishDay", [body.day, header, body.root, body.leafCount, sha256, BigInt(t.usdE8), t.wallets, t.spenders, topTotals(body)]);
// proofs for every leaf (anvil keeps all state)
const proofs = {};
for (const [i, l] of body.leaves.entries()) {
  const tk = body.tokens[l.t];
  const { pairSlots } = await import("../src/lib/slots.mjs");
  const s = pairSlots(tk.kind, { token: tk.address, owner: l.o, spender: l.s, via: l.v });
  if (l.v === 0) {
    const r = await raw("eth_getProof", [tk.address, [s.allowanceSlot, s.balanceSlot], "0x" + B.toString(16)]);
    proofs[i] = { tokenAccount: r.accountProof, permit2Account: [], allowanceSlot: r.storageProof[0].proof, balanceSlot: r.storageProof[1].proof };
  } else {
    const r = await raw("eth_getProof", [tk.address, [s.balanceSlot], "0x" + B.toString(16)]);
    const q = await raw("eth_getProof", [PERMIT2, [s.allowanceSlot], "0x" + B.toString(16)]);
    proofs[i] = { tokenAccount: r.accountProof, permit2Account: q.accountProof, allowanceSlot: q.storageProof[0].proof, balanceSlot: r.storageProof[0].proof };
  }
}
const file = { ...body, sha256, proofs, proofNote: `Storage proofs at block ${B} (local chain).`, chain: { mode: "published", publishTx: pubRc.transactionHash } };
writeFileSync(`${daysDir}/${body.day}.json.gz`, gzipSync(JSON.stringify(file)));
// the publication block for drawSample: ArbSys stand-in number = publishBlock (set at publish) -> advance it for the seed
const day = await pub.readContract({ address: ledger.address, abi: ledger.abi, functionName: "currentDay", args: [body.day] });
const publishBlock = Number(day[1].publishBlock);
await send(0, arb, "setNumber", [BigInt(publishBlock + 3)]);
await send(0, arb, "setHash", [BigInt(publishBlock + 1), keccak256("0x" + "e2e".padStart(64, "0"))]);
// sample index 0 with its proofs, for the browser test of proveSample is not needed: the keeper path is covered by forge.
console.log(JSON.stringify({
  rpc: RPC, ledger: ledger.address, deployBlock: Number(dRc.blockNumber), deployTx: dHash, deployGas: Number(dRc.gasUsed), publishGas: Number(pubRc.gasUsed),
  publisher, day: body.day, root: body.root, leafCount: body.leafCount, block: B, spenders: { S1, S2, S3 }, owners: { o1, o2, o3, o4 }, wallet: accts[1].address.toLowerCase(),
  tokens: { stockA: stockA.address, stockB: stockB.address, usdg: usdg.address, weth: weth.address }, totals: body.totals,
}, null, 1));
void encodeFunctionData;
void proofOf;
