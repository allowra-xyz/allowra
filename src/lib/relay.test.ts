import { test } from "node:test";
import assert from "node:assert/strict";
import { BEACON_SLOT, IMPL_SLOT, PERMIT2, STOCK_FACTORY } from "@/config/chainfacts";
import { MAX_CALL_DATA, MAX_FOREIGN_GAS, checkBatch, isPlainRead, readTargets, runRelay } from "./relay";

// The relay knows AllowraLedger (once deployed), the ETH / USD feed and the CA; tests pass their own known target too.
const KNOWN_ADDR = "0x5fc5360d0400a0fd4f2af552add042d716f1d168";
const KNOWN = new Set([...readTargets(), KNOWN_ADDR]);
const call = (to: string, data = "0x", extra: Record<string, unknown> = {}) => ({ method: "eth_call", params: [{ to, data, ...extra }, "latest"] });
const STRANGER = "0x000000000000000000000000000000000000dead";
const OVERRIDE = { [STRANGER]: { code: "0x00" } };

test("reads of known contracts are priced", () => {
  const out = checkBatch([call(KNOWN_ADDR, "0x18160ddd")], KNOWN);
  assert.ok("units" in out && out.units > 0);
});

test("log queries, unknown calls and signed transactions are refused", () => {
  assert.ok("error" in checkBatch([call(STRANGER)]));
  assert.ok("error" in checkBatch([call(STRANGER, "0xa9059cbb" + "0".repeat(128))]));
  assert.ok("error" in checkBatch([{ method: "eth_sendRawTransaction", params: ["0x02f8"] }]));
  assert.ok("error" in checkBatch([{ method: "eth_getLogs", params: [{ address: KNOWN_ADDR, fromBlock: "0x1", toBlock: "0x2" }] }]));
});

test("plain reads of any address, with a low gas cap: symbol, totalSupply, uid and the factory's tokenAddress", () => {
  const tx = { to: STRANGER, data: "0x06fdde03" } as Record<string, unknown>;
  assert.ok("units" in checkBatch([{ method: "eth_call", params: [tx, "latest"] }]));
  assert.equal(Number(BigInt(tx.gas as string)), MAX_FOREIGN_GAS);
  assert.ok("error" in checkBatch([call(STRANGER, "0x06fdde03", { gas: "0xffffff" })]));
  assert.equal(isPlainRead("0xf514ce36"), true);
  assert.equal(isPlainRead("0x97bb3ce9" + "0".repeat(64)), true);
  assert.equal(isPlainRead("0x97bb3ce9" + "0".repeat(66)), false);
  assert.ok("units" in checkBatch([call(STOCK_FACTORY, "0x97bb3ce9" + "1".repeat(64))]));
});

test("only the ERC-1967 slots are relayed", () => {
  assert.ok("units" in checkBatch([{ method: "eth_getStorageAt", params: [STRANGER, BEACON_SLOT, "latest"] }]));
  assert.ok("units" in checkBatch([{ method: "eth_getStorageAt", params: [STRANGER, IMPL_SLOT, "latest"] }]));
  assert.ok("error" in checkBatch([{ method: "eth_getStorageAt", params: [STRANGER, "0x0", "latest"] }]));
  assert.ok("error" in checkBatch([{ method: "eth_getStorageAt", params: [STRANGER, BEACON_SLOT, "latest", "x"] }]));
});

test("no state override of any kind", () => {
  assert.ok("error" in checkBatch([{ method: "eth_call", params: [{ to: KNOWN_ADDR, data: "0x18160ddd" }, "latest", OVERRIDE] }], KNOWN));
  assert.ok("error" in checkBatch([{ method: "eth_call", params: [{ to: STRANGER, data: "0x06fdde03" }, "latest", {}] }]));
  assert.ok("error" in checkBatch([{ method: "eth_estimateGas", params: [{ to: KNOWN_ADDR, data: "0x" }, "latest", OVERRIDE] }], KNOWN));
});

test("the recount reads pass at a historical block: balanceOf, allowance and the Permit2 allowance", () => {
  const w = "0".repeat(64);
  assert.ok("units" in checkBatch([{ method: "eth_call", params: [{ to: STRANGER, data: "0x70a08231" + w }, "0x82f0a00"] }]));
  assert.ok("units" in checkBatch([{ method: "eth_call", params: [{ to: STRANGER, data: "0xdd62ed3e" + w + w }, "0x82f0a00"] }]));
  assert.ok("units" in checkBatch([{ method: "eth_call", params: [{ to: PERMIT2, data: "0x927da105" + w + w + w }, "latest"] }]));
  assert.ok("error" in checkBatch([{ method: "eth_call", params: [{ to: STRANGER, data: "0x70a08231" + w }, "earliest-ish"] }]));
});

test("no odd fields, value or input tricks", () => {
  assert.ok("error" in checkBatch([call(KNOWN_ADDR, "0x", { TO: STRANGER })], KNOWN));
  assert.ok("error" in checkBatch([call(KNOWN_ADDR, "0x", { value: "0x1" })], KNOWN));
  assert.ok("error" in checkBatch([call(KNOWN_ADDR, "0x00", { input: "0x01" })], KNOWN));
  assert.ok("error" in checkBatch([call(KNOWN_ADDR, `0x${"0".repeat(MAX_CALL_DATA)}`)], KNOWN));
});

test("estimates: the ledger or a plain ETH transfer only", () => {
  assert.ok("units" in checkBatch([{ method: "eth_estimateGas", params: [{ to: KNOWN_ADDR, data: "0x12345678" }] }], KNOWN));
  assert.ok("units" in checkBatch([{ method: "eth_estimateGas", params: [{ to: STRANGER, value: "0x5" }] }]));
  assert.ok("error" in checkBatch([{ method: "eth_estimateGas", params: [{ to: STRANGER, data: "0x095ea7b3" + "0".repeat(128) }] }]));
  assert.ok("error" in checkBatch([{ method: "eth_estimateGas", params: [{ to: STRANGER, value: "5" }] }]));
});

test("batch size and block reads", () => {
  assert.ok("error" in checkBatch([]));
  assert.ok("error" in checkBatch(Array.from({ length: 21 }, () => call(KNOWN_ADDR, "0x18160ddd")), KNOWN));
  assert.ok("error" in checkBatch([{ method: "eth_getBlockByNumber", params: ["latest", true] }]));
  assert.ok("units" in checkBatch([{ method: "eth_getBlockByNumber", params: ["latest", false] }]));
});

test("a refused budget never reaches the RPC", async () => {
  let reached = false;
  const out = await runRelay(call(STRANGER, "0x18160ddd"), {
    charge: async () => "slow down",
    one: async () => ((reached = true), { result: "0x" }),
    many: async () => [],
  });
  assert.equal(out.status, 429);
  assert.equal(reached, false);
});

test("a refused target costs budget and never reaches the RPC", async () => {
  let charged = 0;
  let reached = false;
  const out = await runRelay(call(STRANGER, "0xdeadbeef"), {
    charge: async (u) => ((charged += u), null),
    one: async () => ((reached = true), { result: "0x" }),
    many: async () => [],
  });
  assert.equal(out.status, 400);
  assert.ok(charged > 0);
  assert.equal(reached, false);
});

test("a plain read of a foreign address passes the whole relay with the low gas cap", async () => {
  let gas = "";
  const out = await runRelay(call(STRANGER, "0x18160ddd"), { charge: async () => null, one: async (_m, p) => ((gas = (p[0] as { gas: string }).gas), { result: "0x" }), many: async () => [] });
  assert.equal(out.status, 200);
  assert.equal(Number(BigInt(gas)), MAX_FOREIGN_GAS);
});

test("Multicall3 is not a known target: aggregate3 is refused", () => {
  const MC3 = "0xca11bde05977b3631167028862be2a173976ca11";
  assert.ok(!readTargets().has(MC3));
  assert.ok("error" in checkBatch([call(MC3, "0x82ad56cb" + "0".repeat(256))]));
});
