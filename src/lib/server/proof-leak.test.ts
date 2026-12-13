import { test } from "node:test";
import assert from "node:assert/strict";

// A store whose every call throws an error carrying a credential, and an RPC URL with a secret path that refuses connections.
const SECRET = "redis://user:secret@host:6379";
const thrower = () => {
  throw new Error(`connect ECONNREFUSED ${SECRET}`);
};
// The rate limiter's counter works (so the route answers); every read and write of the live state throws.
const failing = new Proxy({}, { get: (_t, k) => (k === "incrByEx" ? async () => 1 : async () => thrower()) });
(globalThis as Record<string, unknown>).__allowraStore = { connecting: null, cached: failing };
process.env.ROBINHOOD_RPC_URL = "http://127.0.0.1:9/key-SECRETRPC";
process.env.NEXT_PUBLIC_ROBINHOOD_RPC_URL = "http://127.0.0.1:9/key-SECRETRPC";

test("store and RPC error text never reaches the /api/proof JSON", async () => {
  const errors: unknown[] = [];
  const logged = console.error;
  console.error = (...a: unknown[]) => void errors.push(a);
  try {
    const { GET } = await import("../../app/api/proof/route");
    const res = await GET(new Request("http://localhost/api/proof"));
    const text = await res.text();
    assert.equal(res.status, 200, text.slice(0, 200));
    for (const leak of ["secret", "redis://", "user:", "ECONNREFUSED", "SECRETRPC", "127.0.0.1:9"]) assert.equal(text.includes(leak), false, `"${leak}" leaked`);
    const j = JSON.parse(text);
    assert.equal(j.project, "ALLOWRA");
  } finally {
    console.error = logged;
  }
});

test("public errors are fixed words", async () => {
  const { classify, publicError } = await import("./public-error");
  const logged = console.error;
  console.error = () => {};
  try {
    assert.equal(publicError("swaps", new Error(`boom ${SECRET}`)), "swaps: failed");
    assert.equal(classify(new Error("RPC 429: Too Many Requests")), "rpc busy");
    assert.equal(classify(new Error("query returned more than 10000 results")), "answer too large");
  } finally {
    console.error = logged;
  }
});
