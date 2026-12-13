// Browser end-to-end run against a local build on anvil (chain id 4663).
// 1. anvil --port 7241 --chain-id 4663
// 2. node scripts/e2e-setup.mjs <days-dir> > e2e.json
// 3. build with NEXT_DIST_DIR=.next-e2e NEXT_PUBLIC_ROBINHOOD_RPC_URL=http://127.0.0.1:7241 NEXT_PUBLIC_ALLOWRA_LOCAL_LEDGER /
//    NEXT_PUBLIC_ALLOWRA_LOCAL_BLOCK from e2e.json, start it with ROBINHOOD_RPC_URL, ALLOWRA_DAYS_DIR=<days-dir>,
//    ALLOWRA_DAYS_EXCLUSIVE=1 (process environment, not an env file)
// 4. PLAYWRIGHT_PATH=<.../node_modules/playwright/index.mjs> node scripts/e2e-browser.mjs e2e.json [http://localhost:7240]
// A fake EIP-6963 MetaMask (forwarding to anvil, which signs for its unlocked development account) and a fake Phantom are
// injected.
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";

const { chromium } = await import(process.env.PLAYWRIGHT_PATH ?? "playwright");
const E = JSON.parse(readFileSync(process.argv[2] ?? "e2e.json", "utf8"));
const BASE = process.argv[3] ?? "http://localhost:7240";
const ANVIL = E.rpc;
const results = [];
const ok = (name, cond, detail = "") => {
  results.push([cond ? "PASS" : "FAIL", name, detail]);
  console.log(cond ? "PASS" : "FAIL", name, detail);
};

const wallet = (acct) => `(() => {
  const ANVIL = ${JSON.stringify(ANVIL)}; const acct = ${JSON.stringify(acct)};
  let chain = "0x1"; const listeners = {};
  const emit = (ev, v) => (listeners[ev] || []).forEach((f) => f(v));
  const fwd = async (method, params) => { const r = await fetch(ANVIL, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) }).then((x) => x.json()); if (r.error) throw Object.assign(new Error(r.error.message), { code: r.error.code, data: r.error.data }); return r.result; };
  const mm = { isMetaMask: true, on(ev, f) { (listeners[ev] = listeners[ev] || []).push(f); }, removeListener() {}, async request({ method, params }) {
    window.__log = window.__log || []; window.__log.push(method);
    if (method === "eth_requestAccounts" || method === "eth_accounts") return [acct];
    if (method === "eth_chainId") return chain;
    if (method === "wallet_switchEthereumChain") { if (params[0].chainId !== "0x1237" || !window.__added) throw Object.assign(new Error("Unrecognized chain"), { code: 4902 }); chain = "0x1237"; emit("chainChanged", chain); return null; }
    if (method === "wallet_addEthereumChain") { window.__added = params[0]; chain = params[0].chainId; emit("chainChanged", chain); return null; }
    if (method === "wallet_revokePermissions") return null;
    if (method === "wallet_getCapabilities") throw Object.assign(new Error("not supported"), { code: 4200 });
    if (method === "eth_sendTransaction") { window.__sent = (window.__sent || 0) + 1; return fwd(method, [{ ...params[0], from: acct }]); }
    return fwd(method, params || []);
  } };
  const ph = { isPhantom: true, on() {}, removeListener() {}, async request() { throw new Error("no"); } };
  const icon = "data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg'/>";
  const announce = () => {
    window.dispatchEvent(new CustomEvent("eip6963:announceProvider", { detail: Object.freeze({ info: { uuid: "1", name: "MetaMask", icon, rdns: "io.metamask" }, provider: mm }) }));
    window.dispatchEvent(new CustomEvent("eip6963:announceProvider", { detail: Object.freeze({ info: { uuid: "2", name: "Phantom", icon, rdns: "app.phantom" }, provider: ph }) }));
  };
  window.addEventListener("eip6963:requestProvider", announce); announce();
})();`;

const browser = await chromium.launch({ channel: "chrome" });
async function actor(width = 1440, withWallet = true, reduce = false) {
  const ctx = await browser.newContext({ viewport: { width, height: 900 }, bypassCSP: true, reducedMotion: reduce ? "reduce" : "no-preference" });
  if (withWallet) await ctx.addInitScript(wallet(E.wallet));
  const page = await ctx.newPage();
  page.on("pageerror", (e) => console.log("pageerror", e.message));
  return { ctx, page };
}
const stepsDone = (page, sel) =>
  page.waitForFunction((s) => {
    const items = [...document.querySelectorAll(`${s} li`)];
    return items.length >= 5 && items.every((li) => !li.textContent.includes("waiting"));
  }, sel, { timeout: 60000 });
const chips = (page, sel) => page.$$eval(`${sel} li .chip`, (els) => els.map((e) => e.textContent.trim()));

// 1. one-click recount from the hero, no wallet
{
  const { ctx, page } = await actor(1440, false);
  await page.goto(BASE + "/", { waitUntil: "networkidle" });
  ok("hero ring canvas drawn", (await page.getAttribute("[data-testid=hero-ring]", "data-ready")) === "1");
  const t0 = Date.now();
  await page.click("[data-testid=hero-recount]");
  await stepsDone(page, "[data-testid=recount-steps]");
  const c = await chips(page, "[data-testid=recount-steps]");
  ok("recount: header, root, contract root, reads and storage proofs all pass", c.length === 5 && c.every((x) => x === "pass"), `${c.join(",")} in ${Date.now() - t0} ms`);
  await page.click("[data-testid=tab-pairs]");
  const rows = await page.$$eval("[data-testid=recount-panel] tbody tr", (r) => r.length);
  ok("recount: pairs tab lists the picked pairs", rows >= 1, `${rows} rows`);
  await page.click("[data-testid=tab-graph]");
  ok("recount: graph drawn", (await page.$("[data-testid=recount-graph]")) !== null);
  ok("no transaction sent by the recount", (await page.evaluate(() => window.__sent ?? 0)) === 0);
  await ctx.close();
}

// 2. wallet dialog, add chain, navbar chip, menu, disconnect
{
  const { ctx, page } = await actor(1440, true);
  await page.goto(BASE + "/", { waitUntil: "networkidle" });
  await page.locator("header .qs-navconnect").first().click();
  const dialog = page.locator("[role=dialog]").first();
  await dialog.waitFor();
  const text = await dialog.innerText();
  ok("wallet dialog lists MetaMask as detected", /Detected/i.test(text) && /MetaMask/.test(text));
  const phantomDisabled = await dialog.locator("button:has-text('Phantom')").first().isDisabled().catch(() => false);
  ok("Phantom shown but disabled", phantomDisabled);
  ok("WalletConnect row says not configured", /Not configured/i.test(text));
  ok("dialog footer names the chain id", /4663/.test(text));
  await dialog.locator("button:has-text('MetaMask')").first().click();
  await page.waitForSelector("[data-testid=account-chip], .qs-acct", { timeout: 15000 });
  ok("connect added Robinhood Chain to the wallet", await page.evaluate(() => Boolean(window.__added && window.__added.chainId === "0x1237")));
  await page.locator(".qs-acct").first().click();
  const menu = await page.locator(".qs-menu").first().innerText();
  ok("account menu: open app, copy, explorer, disconnect", /Open app/i.test(menu) && /Copy/i.test(menu) && /explorer/i.test(menu) && /Disconnect/i.test(menu));
  await page.locator(".qs-menu-item.bad, .qs-menu button:has-text('Disconnect')").first().click();
  await page.waitForSelector("header .qs-navconnect", { timeout: 10000 });
  ok("disconnect returns the Connect button", true);
  await ctx.close();
}

// 3. evidence: leaf check and drawSample through the wallet
{
  const { ctx, page } = await actor(1440, true);
  await page.goto(BASE + "/evidence", { waitUntil: "networkidle" });
  await page.click("[data-testid=leaf-run]");
  await stepsDone(page, "[data-testid=leaf-steps]");
  const c = await chips(page, "[data-testid=leaf-steps]");
  ok("leaf check: every step passes", c.every((x) => x === "pass"), c.join(","));
  await page.click("[data-testid=draw-sample]"); // opens the dialog when not connected
  const dlg = page.locator("[role=dialog]").first();
  if (await dlg.isVisible().catch(() => false)) {
    await dlg.locator("button:has-text('MetaMask')").first().click();
    await page.waitForSelector(".qs-acct", { timeout: 15000 });
    await page.click("[data-testid=draw-sample]");
  }
  await page.waitForFunction(() => /Done in block|Failed|refused|declined/i.test(document.querySelector("[data-testid=ledger-actions]")?.textContent ?? ""), null, { timeout: 60000 });
  const out = await page.locator("[data-testid=ledger-actions]").innerText();
  ok("drawSample sent from the wallet and mined", /Done in block/.test(out), out.replace(/\s+/g, " ").slice(0, 120));
  await ctx.close();
}

// 4. local deploy page: localhost only, creation code hash, deploy from the wallet, then verify-deployment
{
  const { ctx, page } = await actor(1440, true);
  await page.goto(BASE + "/deploy", { waitUntil: "networkidle" });
  const sha = await page.textContent("[data-testid=creation-sha]");
  ok("deploy page shows the creation code sha256", /^0x[0-9a-f]{64}$/.test((sha ?? "").trim()), sha);
  await page.fill("[data-testid=publisher-input]", E.publisher);
  await page.click("[data-testid=deploy-btn]");
  const dlg = page.locator("[role=dialog]").first();
  await dlg.waitFor();
  await dlg.locator("button:has-text('MetaMask')").first().click();
  await page.waitForSelector(".qs-acct", { timeout: 15000 });
  await page.click("[data-testid=deploy-btn]");
  await page.waitForSelector("[data-testid=deploy-address]", { timeout: 60000 });
  const addr = (await page.textContent("[data-testid=deploy-address]")).trim();
  const status = await page.textContent("[data-testid=deploy-status]");
  const tx = /tx (0x[0-9a-f]{64})/.exec(status ?? "")?.[1];
  ok("AllowraLedger deployed from the wallet", /^0x[0-9a-fA-F]{40}$/.test(addr), `${addr}`);
  try {
    const outV = execFileSync("node", ["scripts/verify-deployment.mjs", "--ledger", addr, "--tx", tx, "--publisher", E.publisher], { env: { ...process.env, VERIFY_RPC_URL: ANVIL }, encoding: "utf8" });
    ok("verify-deployment passes for the browser deployment", /All checks passed/.test(outV), outV.trim().split("\n").filter((l) => /gas used/.test(l)).join(" "));
  } catch (e) {
    ok("verify-deployment passes for the browser deployment", false, String(e.stdout ?? e).slice(0, 400));
  }
  await ctx.close();
}

// 5. address and spender pages read live
{
  const { ctx, page } = await actor(1440, false);
  await page.goto(BASE + `/address/${E.owners.o2}`, { waitUntil: "networkidle" });
  await page.waitForFunction(() => !document.querySelector("[data-testid=address-table]")?.textContent.includes("reading"), null, { timeout: 30000 });
  const t = await page.locator("[data-testid=address-table]").innerText();
  ok("address page lists open approvals with live status", /unchanged/i.test(t), t.split("\n").length + " lines");
  await page.goto(BASE + `/spender/${E.spenders.S1}`, { waitUntil: "networkidle" });
  await page.waitForFunction(() => !document.querySelector("[data-testid=live-code]")?.textContent.includes("reading"), null, { timeout: 30000 });
  const lc = await page.locator("[data-testid=live-code]").innerText();
  ok("spender page: live implementation slot and admin wallet", /0x7171/.test(lc) && /a wallet/.test(lc));
  await page.goto(BASE + "/spenders", { waitUntil: "networkidle" });
  await page.fill("[data-testid=board-filter]", "NVDA");
  const n = await page.$$eval("[data-testid=board-table] tbody tr", (r) => r.length);
  ok("board filter by token symbol", n === 1, `${n} rows`);
  await ctx.close();
}

// 6. no sideways overflow, before and after connecting, 360 to 1440
for (const w of [360, 390, 768, 1024, 1440]) {
  const { ctx, page } = await actor(w, true);
  const bad = [];
  for (const p of ["/", "/spenders", `/spender/${E.spenders.S1}`, "/evidence", "/method", "/token", `/address/${E.owners.o2}`]) {
    await page.goto(BASE + p, { waitUntil: "networkidle" });
    const o = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    if (o > 1) bad.push(`${p} +${o}px`);
  }
  // header after connect
  await page.goto(BASE + "/", { waitUntil: "networkidle" });
  await page.locator("header .qs-navconnect").first().click();
  await page.locator("[role=dialog] button:has-text('MetaMask')").first().click();
  await page.waitForSelector(".qs-acct", { timeout: 15000 });
  const hdr = await page.evaluate(() => {
    const h = document.querySelector("[data-testid=site-header]");
    const pills = [...h.querySelectorAll(".pill")].map((e) => e.getBoundingClientRect());
    const overlap = pills.length === 2 && pills[0].right > pills[1].left;
    return { over: document.documentElement.scrollWidth - window.innerWidth, overlap, right: Math.max(...pills.map((r) => r.right)) - window.innerWidth };
  });
  if (hdr.over > 1 || hdr.overlap || hdr.right > 1) bad.push(`header after connect ${JSON.stringify(hdr)}`);
  ok(`no overflow at ${w}px (7 pages + header after connect)`, bad.length === 0, bad.join("; "));
  await ctx.close();
}

// 7. reduced motion: everything visible, ring still
{
  const { ctx, page } = await actor(1440, false, true);
  await page.goto(BASE + "/", { waitUntil: "networkidle" });
  const hidden = await page.$$eval("[data-reveal]", (els) => els.filter((e) => getComputedStyle(e).opacity === "0").length);
  ok("reduced motion: no content left hidden", hidden === 0, `${hidden} hidden`);
  await ctx.close();
}

await browser.close();
const fails = results.filter((r) => r[0] === "FAIL").length;
console.log(`\n${results.length - fails} passed, ${fails} failed`);
process.exit(fails ? 1 : 0);
