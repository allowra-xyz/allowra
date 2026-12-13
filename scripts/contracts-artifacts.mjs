#!/usr/bin/env node
// Copies the AllowraLedger ABI and creation bytecode from the forge build (contracts/out) into src/lib/contracts/ for the
// site, the local deploy page, the keeper and verify-deployment, and prints the sha256 of the creation code (the deploy page
// shows the same number). Run after `forge build` in contracts/.
//   node scripts/contracts-artifacts.mjs            write
//   node scripts/contracts-artifacts.mjs --check    write nothing; exit 1 if the committed files differ from the build
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const j = JSON.parse(readFileSync(join(root, "contracts", "out", "AllowraLedger.sol", "AllowraLedger.json"), "utf8"));
const bytecode = j.bytecode.object;
const sha = createHash("sha256").update(Buffer.from(bytecode.slice(2), "hex")).digest("hex");
const dir = join(root, "src", "lib", "contracts");
const files = {
  "ledger-abi.json": JSON.stringify(j.abi) + "\n",
  "bytecode.json": JSON.stringify({ AllowraLedger: bytecode, creationSha256: "0x" + sha }) + "\n",
};

if (process.argv.includes("--check")) {
  const stale = Object.entries(files).filter(([f, body]) => {
    try {
      return readFileSync(join(dir, f), "utf8") !== body;
    } catch {
      return true;
    }
  });
  for (const [f] of stale) console.log(`FAIL src/lib/contracts/${f} differs from contracts/out (run npm run contracts:artifacts)`);
  if (stale.length) process.exit(1);
  console.log("PASS src/lib/contracts matches the forge build");
} else {
  mkdirSync(dir, { recursive: true });
  for (const [f, body] of Object.entries(files)) writeFileSync(join(dir, f), body);
  console.log(`AllowraLedger creation code ${(bytecode.length - 2) / 2} bytes, sha256 0x${sha}`);
}
