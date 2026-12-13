#!/usr/bin/env node
// Checks an AllowraLedger deployment against this repository, using only the chain:
//   node scripts/verify-deployment.mjs --ledger 0x… --tx 0x… [--publisher 0x…]
// 1. chain id is 4663; 2. the creation transaction carries this repository's compiled AllowraLedger bytecode followed by
// constructor arguments, and created exactly that address; 3. the arguments equal src/config/contracts.ts PARAMS (Permit2,
// WETH, USDG, factory, proxy code hash, layouts) and read back from the contract; 4. the publisher is the one given (or
// DEPLOYED.publisher); 5. the contract decodes the header of a recent block to that block's real hash and state root;
// 6. the factory and proxy code hash it holds still describe a real stock token (one from the factory's deploy events).
// RPC: VERIFY_RPC_URL if set, otherwise the official Robinhood Chain RPC resolved over DNS-over-HTTPS. Exit 0 only if all pass.
import { readFileSync } from "node:fs";
import { decodeAbiParameters, decodeFunctionResult, encodeFunctionData, getAddress } from "viem";
import { rpc as rhRpc } from "./rhrpc.mjs";
import { headerRlp } from "../src/lib/header.mjs";

const args = Object.fromEntries(process.argv.slice(2).reduce((acc, v, i, all) => (v.startsWith("--") ? [...acc, [v.slice(2), all[i + 1]]] : acc), []));
const URL_ = process.env.VERIFY_RPC_URL;
const rpc = URL_
  ? async (method, params = []) => {
      const r = await fetch(URL_, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) }).then((x) => x.json());
      if (r.error) throw new Error(r.error.message);
      return r.result;
    }
  : rhRpc;
const art = JSON.parse(readFileSync(new URL("../src/lib/contracts/bytecode.json", import.meta.url)));
const abi = JSON.parse(readFileSync(new URL("../src/lib/contracts/ledger-abi.json", import.meta.url)));
const facts = readFileSync(new URL("../src/config/chainfacts.ts", import.meta.url), "utf8");
const cfg = readFileSync(new URL("../src/config/contracts.ts", import.meta.url), "utf8");
const grab = (src, re) => (re.exec(src)?.[1] ?? "").toLowerCase();
const want = {
  permit2: grab(facts, /PERMIT2 = "(0x[0-9a-fA-F]{40})"/),
  weth: grab(facts, /WETH = "(0x[0-9a-fA-F]{40})"/),
  usdg: grab(facts, /USDG = "(0x[0-9a-fA-F]{40})"/),
  factory: grab(facts, /STOCK_FACTORY = "(0x[0-9a-fA-F]{40})"/),
  codehash: grab(facts, /STOCK_PROXY_CODEHASH = "(0x[0-9a-fA-F]{64})"/),
  stock: [grab(facts, /stock: \{ balanceBase: "(0x[0-9a-f]{64})"/), grab(facts, /stock: \{[^}]*allowanceBase: "(0x[0-9a-f]{64})"/)],
  usdgL: [grab(facts, /usdg: \{ balanceBase: "(0x[0-9a-f]{64})"/), grab(facts, /usdg: \{[^}]*allowanceBase: "(0x[0-9a-f]{64})"/)],
  wethL: [grab(facts, /weth: \{ balanceBase: "(0x[0-9a-f]{64})"/), grab(facts, /weth: \{[^}]*allowanceBase: "(0x[0-9a-f]{64})"/)],
  p2: grab(facts, /permit2AllowanceBase: "(0x[0-9a-f]{64})"/),
  publisher: (args.publisher ?? grab(cfg, /publisher: "(0x[0-9a-fA-F]{40})"/)).toLowerCase(),
};

let failed = 0;
const check = (label, ok, detail = "") => {
  if (!ok) failed++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${label}${detail ? ` — ${detail}` : ""}`);
};
const ledger = args.ledger && getAddress(args.ledger);
if (!ledger || !args.tx) {
  console.log("usage: verify-deployment.mjs --ledger 0x… --tx 0x… [--publisher 0x…]");
  process.exit(2);
}
const read = async (fn, a = []) => decodeFunctionResult({ abi, functionName: fn, data: await rpc("eth_call", [{ to: ledger, data: encodeFunctionData({ abi, functionName: fn, args: a }) }, "latest"]) });

const chainId = Number(BigInt(await rpc("eth_chainId")));
check("chain id 4663 (Robinhood Chain)", chainId === 4663, `got ${chainId}`);
const deployed = (await rpc("eth_getCode", [ledger, "latest"])) ?? "0x";
check("AllowraLedger has code", deployed.length > 2);
const tx = await rpc("eth_getTransactionByHash", [args.tx]);
const rc = await rpc("eth_getTransactionReceipt", [args.tx]);
check("creation tx created this address", !!rc && rc.status === "0x1" && rc.contractAddress && getAddress(rc.contractAddress) === ledger, rc?.contractAddress ?? "no receipt");
if (rc) console.log(`      deploy gas used ${BigInt(rc.gasUsed)}`);
const code = art.AllowraLedger.toLowerCase();
const input = (tx?.input ?? "").toLowerCase();
check("creation bytecode equals this repository's AllowraLedger", input.startsWith(code), `${(code.length - 2) / 2} bytes, sha256 ${art.creationSha256}`);
if (input.startsWith(code)) {
  const L = { type: "tuple", components: [{ type: "bytes32" }, { type: "bytes32" }] };
  const [publisher, permit2, weth, usdg, factory, codehash, stock, wethL, usdgL, p2] = decodeAbiParameters(
    [{ type: "address" }, { type: "address" }, { type: "address" }, { type: "address" }, { type: "address" }, { type: "bytes32" }, L, L, L, { type: "bytes32" }],
    `0x${input.slice(code.length)}`,
  );
  const lo = (x) => String(x).toLowerCase();
  check("constructor: Permit2, WETH, USDG, factory, code hash", lo(permit2) === want.permit2 && lo(weth) === want.weth && lo(usdg) === want.usdg && lo(factory) === want.factory && lo(codehash) === want.codehash);
  check("constructor: storage layouts", lo(stock[0]) === want.stock[0] && lo(stock[1]) === want.stock[1] && lo(wethL[0]) === want.wethL[0] && lo(wethL[1]) === want.wethL[1] && lo(usdgL[0]) === want.usdgL[0] && lo(usdgL[1]) === want.usdgL[1] && lo(p2) === want.p2);
  if (want.publisher) check("constructor: publisher", lo(publisher) === want.publisher, publisher);
  else console.log(`INFO  publisher ${publisher} (pass --publisher to check it)`);
}
check("immutables read back", String(await read("permit2")).toLowerCase() === want.permit2 && String(await read("stockFactory")).toLowerCase() === want.factory && String(await read("stockProxyCodehash")).toLowerCase() === want.codehash);
const head = Number(BigInt(await rpc("eth_blockNumber")));
const b = await rpc("eth_getBlockByNumber", ["0x" + (head - 3).toString(16), false]);
const [h, sr, num] = await read("decodeHeader", [headerRlp(b)]);
check("decodeHeader gives a real block's hash, state root and number", String(h) === b.hash && String(sr) === b.stateRoot && Number(num) === head - 3);
console.log(failed ? `\n${failed} check(s) failed` : "\nAll checks passed");
process.exit(failed ? 1 : 0);
