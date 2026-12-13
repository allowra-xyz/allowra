#!/usr/bin/env node
// Scope of the index: every official Robinhood stock token (from the token factory's own deploy events, each one checked on
// chain: proxy code hash, factory.tokenAddress(uid) == token, totalSupply > 0) plus USDG and WETH.
// Writes ../referensi/index-cache/scope.json.   node scripts/index-scope.mjs
import { writeFileSync, mkdirSync, readFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { decodeAbiParameters, encodeFunctionData, decodeFunctionResult, keccak256 } from "viem";
import { paced, eachLogs } from "./rhlogs.mjs";

const FACTORY = "0x4783c67b63de2b358ac5951a7d41f47a38f3c046";
const DEPLOYED_TOPIC = "0xd9b0c6a1c0de228715ad0fa09f3259686ee84f8cc675e03ef7e47a9cdafa76d6";
const PROXY_CODEHASH = "0x6c1fdd40002dcb440c7fff6a84171404d279ccb057803b65826f7546acd65630";
const MULTICALL3 = "0xca11bde05977b3631167028862be2a173976ca11";
const dir = process.env.INDEX_CACHE_DIR ?? fileURLToPath(new URL("../../referensi/index-cache/", import.meta.url));
mkdirSync(dir, { recursive: true });

const mc = [{ name: "aggregate3", type: "function", stateMutability: "payable", inputs: [{ name: "calls", type: "tuple[]", components: [{ name: "target", type: "address" }, { name: "allowFailure", type: "bool" }, { name: "callData", type: "bytes" }] }], outputs: [{ name: "returnData", type: "tuple[]", components: [{ name: "success", type: "bool" }, { name: "returnData", type: "bytes" }] }] }];
export async function multicall(calls, block = "latest") {
  const out = [];
  for (let i = 0; i < calls.length; i += 400) {
    const part = calls.slice(i, i + 400);
    const data = encodeFunctionData({ abi: mc, functionName: "aggregate3", args: [part.map((c) => ({ target: c.to, allowFailure: true, callData: c.data }))] });
    const r = await paced("eth_call", [{ to: MULTICALL3, data, gas: "0x5f5e100" }, block]);
    out.push(...decodeFunctionResult({ abi: mc, functionName: "aggregate3", data: r }));
  }
  return out;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const head = parseInt(await paced("eth_blockNumber", []), 16);
  const deployed = [];
  await eachLogs({ address: FACTORY, topics: [DEPLOYED_TOPIC] }, 0, head, (logs) => {
    for (const l of logs) {
      const [token, name, symbol] = decodeAbiParameters([{ type: "address" }, { type: "string" }, { type: "string" }], l.data);
      deployed.push({ address: token.toLowerCase(), uid: l.topics[1], name, symbol, block: parseInt(l.blockNumber, 16) });
    }
  });
  console.log("factory deploy events", deployed.length, "to block", head);
  // code hashes of every deployed token in one read (helper code placed by state override, nothing is sent)
  const helper = JSON.parse(readFileSync(new URL("../contracts/out/AllowraReadHelper.sol/AllowraReadHelper.json", import.meta.url), "utf8"));
  const VIRTUAL = "0x00000000000000000000000000000000a110a110";
  const hdata = encodeFunctionData({ abi: helper.abi, functionName: "codeHashes", args: [deployed.map((d) => d.address)] });
  const hres = await paced("eth_call", [{ to: VIRTUAL, data: hdata, gas: "0x5f5e100" }, "latest", { [VIRTUAL]: { code: helper.deployedBytecode.object } }]);
  const hashes = decodeFunctionResult({ abi: helper.abi, functionName: "codeHashes", data: hres });
  const tokens = deployed.map((d, i) => ({ ...d, codehash: hashes[i] }));
  // factory.tokenAddress(bytes32) = 0x… ; totalSupply() = 0x18160ddd ; decimals() = 0x313ce567
  const tokenAddressSel = keccak256(new TextEncoder().encode("tokenAddress(bytes32)")).slice(0, 10);
  const cs = tokens.flatMap((t) => [
    { to: FACTORY, data: tokenAddressSel + t.uid.slice(2) },
    { to: t.address, data: "0x18160ddd" },
    { to: t.address, data: "0x313ce567" },
  ]);
  const res = await multicall(cs);
  tokens.forEach((t, i) => {
    const [fa, ts, dec] = res.slice(i * 3, i * 3 + 3);
    t.factoryOk = fa.success && ("0x" + fa.returnData.slice(-40)).toLowerCase() === t.address;
    t.supply = ts.success ? BigInt(ts.returnData).toString() : null;
    t.decimals = dec.success ? Number(BigInt(dec.returnData)) : null;
    t.official = t.codehash === PROXY_CODEHASH && t.factoryOk && t.supply !== null && BigInt(t.supply) > 0n;
  });
  const official = tokens.filter((t) => t.official);
  console.log("official", official.length, "not official", tokens.length - official.length, tokens.filter((t) => !t.official).map((t) => t.symbol + ":" + (t.codehash === PROXY_CODEHASH) + t.factoryOk + t.supply).join(" "));
  writeFileSync(dir + "scope.json", JSON.stringify({ head, readAt: new Date().toISOString(), factory: FACTORY, tokens }, null, 1));
}
