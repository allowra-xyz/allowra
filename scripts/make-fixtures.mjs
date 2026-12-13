#!/usr/bin/env node
// Builds forge fixtures with REAL Merkle-Patricia proofs: deploys the test tokens on a local anvil (chain 4663), sets
// balances and approvals, mines, then asks anvil for eth_getProof of every slot the ledger checks and the RLP header of the
// snapshot block. Writes contracts/test/fixtures/state.json. Run: anvil --port 7241 --chain-id 4663 & node scripts/make-fixtures.mjs
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { createPublicClient, createWalletClient, http, keccak256, encodeAbiParameters, maxUint256, pad, numberToHex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { headerRlp } from "./lib/header.mjs";

const RPC = process.env.ANVIL_URL ?? "http://127.0.0.1:7241";
const art = (f, n) => JSON.parse(readFileSync(new URL(`../contracts/out/${f}/${n}.json`, import.meta.url), "utf8"));
const chain = { id: 4663, name: "anvil", nativeCurrency: { name: "ETH", symbol: "ETH", decimals: 18 }, rpcUrls: { default: { http: [RPC] } } };
const pub = createPublicClient({ chain, transport: http(RPC) });
// anvil's well-known development keys (public test mnemonic), never used on a real network
const KEYS = ["0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80", "0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d", "0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a", "0x7c852118294e51e653712a81e05800f419141751be58f605c371e15141b007a6", "0x47e179ec197488593b187f80a00eb0da91f1b9d0b13f8733639f19c30a34926a"];
const accts = KEYS.map((k) => privateKeyToAccount(k));
const wallet = (i) => createWalletClient({ chain, transport: http(RPC), account: accts[i] });
const OZ = "0x52c63247e1f47db19d5ce0460030c497f067ca4cebf71ba98eeadabe20bace00";
const b32 = (n) => pad(numberToHex(n), { size: 32 });
// layouts read from Robinhood Chain (scripts/probe-layout2.mjs): USDG balances 1 / allowances 3, WETH 51 / 52
const USDG_BAL = b32(1), USDG_ALW = b32(3), WETH_BAL = b32(51), WETH_ALW = b32(52);

async function deploy(name, args = [], file = "MockLayoutToken.sol") {
  const a = art(file, name);
  const hash = await wallet(0).deployContract({ abi: a.abi, bytecode: a.bytecode.object, args });
  const r = await pub.waitForTransactionReceipt({ hash });
  return { address: r.contractAddress.toLowerCase(), abi: a.abi };
}
async function send(i, c, fn, args) {
  const hash = await wallet(i).writeContract({ address: c.address, abi: c.abi, functionName: fn, args });
  await pub.waitForTransactionReceipt({ hash });
}

const stockA = await deploy("MockLayoutToken", [OZ, b32(BigInt(OZ) + 1n), b32(0xa11ce)]);
const stockB = await deploy("MockLayoutToken", [OZ, b32(BigInt(OZ) + 1n), b32(0xb0b)]);
const copy = await deploy("MockLayoutToken", [OZ, b32(BigInt(OZ) + 1n), b32(0xa11ce)]); // same code, not named by the factory
const weth = await deploy("MockLayoutToken", [WETH_BAL, WETH_ALW, b32(0)]);
const usdg = await deploy("MockLayoutToken", [USDG_BAL, USDG_ALW, b32(0)]);
const permit2 = await deploy("MockPermit2", [], "MockLayoutToken.sol");
const factory = await deploy("MockFactory", [], "MockLayoutToken.sol");
await send(0, factory, "set", [b32(0xa11ce), stockA.address]);
await send(0, factory, "set", [b32(0xb0b), stockB.address]);

const [, o1, o2, o3, o4] = accts.map((a) => a.address.toLowerCase());
const S1 = "0x1111111111111111111111111111111111111111", S2 = "0x2222222222222222222222222222222222222222", S3 = "0x3333333333333333333333333333333333333333";
for (const [t, o, amt] of [[stockA, o1, 10n ** 20n], [stockA, o2, 5n * 10n ** 18n], [stockB, o1, 7n * 10n ** 18n], [weth, o3, 3n * 10n ** 18n], [usdg, o2, 1000n * 10n ** 18n], [copy, o4, 10n ** 18n], [usdg, o4, 50n * 10n ** 18n]]) await send(0, t, "mint", [o, amt]);
const idx = (o) => [o1, o2, o3, o4].indexOf(o) + 1;
// ERC-20 approvals: max, exact, revoked, larger than balance
await send(idx(o1), stockA, "approve", [S1, maxUint256]);
await send(idx(o2), stockA, "approve", [S1, 2n * 10n ** 18n]);
await send(idx(o1), stockB, "approve", [S2, 10n ** 30n]);
await send(idx(o3), weth, "approve", [S1, 10n ** 18n]);
await send(idx(o3), weth, "approve", [S2, 5n]);
await send(idx(o3), weth, "approve", [S2, 0n]); // revoked
await send(idx(o2), usdg, "approve", [permit2.address, maxUint256]);
await send(idx(o4), copy, "approve", [S1, maxUint256]); // out-of-scope token
await send(idx(o4), usdg, "approve", [S3, 123n]); // the pair the bad root leaves out
const now = Number((await pub.getBlock()).timestamp);
// Permit2 allowances: open, expired, max amount
await send(idx(o2), permit2, "approve", [usdg.address, S2, 400n * 10n ** 18n, now + 86400 * 30]);
await send(idx(o2), permit2, "approve", [usdg.address, S3, 10n ** 18n, now - 10]);
await send(idx(o2), permit2, "approve", [stockA.address, S3, (1n << 160n) - 1n, now + 3600]);
await fetch(RPC, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "evm_mine", params: [] }) });

const block = await pub.request({ method: "eth_getBlockByNumber", params: ["latest", false] });
const rlp = headerRlp(block);
if (keccak256(rlp) !== block.hash) throw new Error("header re-encoding does not match the block hash");
const enc = (a, b) => keccak256(encodeAbiParameters([{ type: "address" }, { type: "bytes32" }], [a, b]));
const layout = (t) => (t === weth.address ? [WETH_BAL, WETH_ALW] : t === usdg.address ? [USDG_BAL, USDG_ALW] : [OZ, b32(BigInt(OZ) + 1n)]);
function slots(t, o, s, via) {
  const [bb, ab] = layout(t);
  const balanceSlot = enc(o, bb);
  const allowanceSlot = via === 0 ? enc(s, enc(o, ab)) : enc(s, enc(t, enc(o, b32(1))));
  return { allowanceSlot, balanceSlot };
}
const proof = (addr, keys) => pub.request({ method: "eth_getProof", params: [addr, keys, block.number] });

// every pair the fixture knows about, open or not
const all = [
  [stockA, o1, S1, 0], [stockA, o2, S1, 0], [stockB, o1, S2, 0], [weth, o3, S1, 0], [weth, o3, S2, 0], [usdg, o2, permit2.address, 0],
  [copy, o4, S1, 0], [usdg, o4, S3, 0], [usdg, o2, S2, 1], [usdg, o2, S3, 1], [stockA, o2, S3, 1],
].map(([t, o, s, via]) => ({ token: t.address, owner: o, spender: s, via }));
const pairs = [];
for (const p of all) {
  const { allowanceSlot, balanceSlot } = slots(p.token, p.owner, p.spender, p.via);
  const tp = await proof(p.token, p.via === 0 ? [allowanceSlot, balanceSlot] : [balanceSlot]);
  let allowance, expiration = 0n, allowanceProof, p2Account = [];
  if (p.via === 0) {
    allowance = BigInt(tp.storageProof[0].value);
    allowanceProof = tp.storageProof[0].proof;
  } else {
    const pp = await proof(permit2.address, [allowanceSlot]);
    const packed = BigInt(pp.storageProof[0].value);
    allowance = packed & ((1n << 160n) - 1n);
    expiration = (packed >> 160n) & ((1n << 48n) - 1n);
    allowanceProof = pp.storageProof[0].proof;
    p2Account = pp.accountProof;
  }
  const bp = tp.storageProof[p.via === 0 ? 1 : 0];
  pairs.push({ ...p, allowance: allowance.toString(), expiration: expiration.toString(), balance: BigInt(bp.value).toString(), tokenAccount: tp.accountProof, permit2Account: p2Account, allowanceSlot: allowanceProof, balanceSlot: bp.proof });
}
const code = async (a) => pub.getCode({ address: a });
const out = {
  blockNumber: Number(block.number), blockHash: block.hash, timestamp: Number(block.timestamp), stateRoot: block.stateRoot, header: rlp,
  stockA: stockA.address, stockB: stockB.address, copy: copy.address, weth: weth.address, usdg: usdg.address, permit2: permit2.address, factory: factory.address,
  stockCode: await code(stockA.address), stockBCode: await code(stockB.address), copyCode: await code(copy.address), factoryCode: await code(factory.address),
  stockCodehash: keccak256(await code(stockA.address)), usdgBalanceBase: USDG_BAL, usdgAllowanceBase: USDG_ALW, wethBalanceBase: WETH_BAL, wethAllowanceBase: WETH_ALW, ozBase: OZ,
  pairs,
};
mkdirSync(new URL("../contracts/test/fixtures/", import.meta.url), { recursive: true });
writeFileSync(new URL("../contracts/test/fixtures/state.json", import.meta.url), JSON.stringify(out, null, 1));
console.log("fixture: block", out.blockNumber, "pairs", pairs.length, pairs.map((p) => `${p.via}:${p.allowance}/${p.balance}`).join(" "));
