import { test } from "node:test";
import assert from "node:assert/strict";
import { RpcError, rpc } from "./feeds/rpc";

// Every upstream answer below comes from a stubbed fetch; the rule under test is that no upstream text reaches the caller.
function stubUpstream(error: Record<string, unknown>) {
  const calls: string[] = [];
  globalThis.fetch = (async (url: string) => {
    calls.push(String(url));
    return new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, error }), { status: 200, headers: { "content-type": "application/json" } });
  }) as typeof fetch;
  return calls;
}

async function failure(method: string, params: unknown[]): Promise<RpcError> {
  try {
    await rpc(method, params);
  } catch (e) {
    assert.ok(e instanceof RpcError);
    return e;
  }
  throw new Error("expected a failure");
}

test("a revert (code 3) carrying a provider URL returns only the fixed message and its hex data", async () => {
  const calls = stubUpstream({ code: 3, message: "execution reverted: https://x.alchemy.com/v2/SECRETKEY123456789012345", data: "0x08c379a0" });
  const e = await failure("eth_call", [{ to: "0x5fc5360d0400a0fd4f2af552add042d716f1d168", data: "0x" }, "latest"]);
  const out = JSON.stringify({ message: e.message, data: e.data });
  assert.equal(e.message, "execution reverted");
  assert.equal(e.data, "0x08c379a0");
  assert.ok(!/alchemy/i.test(out) && !/SECRET/.test(out));
  assert.equal(calls.length, 1, "a revert is final: no other endpoint is asked");
});

test("any other upstream error (code -32000 with a URL) becomes the generic text, final for sends", async () => {
  const calls = stubUpstream({ code: -32000, message: "nonce too low at https://x.alchemy.com/v2/SECRETKEY123456789012345" });
  const e = await failure("eth_sendRawTransaction", ["0x02"]);
  assert.equal(e.message, "RPC refused the request");
  assert.equal(e.data, null);
  assert.equal(e.revert, false);
  assert.ok(!/alchemy|SECRET/i.test(e.message));
  assert.equal(calls.length, 1, "a refused send is not retried on another endpoint");
});

test("revert data that is not plain even-length hex (or too long) is dropped", async () => {
  for (const data of ["0x08c379a0zz", "see https://x.alchemy.com", "0x123", "0x" + "ab".repeat(2049)]) {
    stubUpstream({ code: 3, message: "execution reverted", data });
    const e = await failure("eth_call", [{ to: "0x5fc5360d0400a0fd4f2af552add042d716f1d168", data: "0x" }, "latest"]);
    assert.equal(e.data, null, `dropped: ${data.slice(0, 20)}`);
    assert.equal(e.message, "execution reverted");
  }
});
