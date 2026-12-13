import { BRAND, CHAIN } from "@/config/brand";
import { CONTRACTS, DEPLOYED, EVIDENCE_TXS, PARAMS, POWERS, ledgerLive } from "@/config/contracts";
import { CREATION } from "@/lib/abi";
import { allowPublic, tooMany } from "@/lib/guard";
import { ledgerState } from "@/lib/server/ledger";
import { ok } from "@/lib/server/respond";
import { getStore } from "@/lib/server/store";
import { days, latest, priceAgeLine, summary } from "@/lib/server/view";
import { LIMITS } from "@/lib/seo";

export const dynamic = "force-dynamic";
export const maxDuration = 20;

/* GET /api/proof: everything the site claims, with the address, block or hash that backs it. Nothing here is typed in by hand. */
export async function GET(request: Request) {
  if (!(await allowPublic(getStore(), request, "proof", 20, 400))) return tooMany();
  const d = latest();
  const chain = await ledgerState();
  return ok(
    {
      project: BRAND.name,
      chain: { name: CHAIN.name, id: CHAIN.id },
      limits: LIMITS,
      counting: {
        pair: "(token, owner, spender, via): via 0 = ERC-20 approve, via 1 = Permit2 internal allowance",
        open: "ERC-20: allowance > 0 at the snapshot block. Permit2: amount > 0 and expiration >= the snapshot block's timestamp.",
        pullable: "ERC-20: min(allowance, balance). Permit2: min(amount, the owner's ERC-20 allowance to Permit2, balance).",
        dollars: "Chainlink feed answer at the snapshot block (8 decimals); stock tokens are counted in shares (raw amount x uiMultiplier / 1e18). Tokens without a feed count $0 and are listed.",
        candidates: "Every (token, owner, spender) seen in an Approval event of a tracked token, and every (token, owner, spender) seen in a Permit2 Approval or Permit event for a tracked token.",
        tracked: { stockTokens: "runtime code hash " + PARAMS.stockProxyCodehash + " and listed by the factory " + PARAMS.stockFactory, usdg: PARAMS.usdg, weth: PARAMS.weth, permit2: PARAMS.permit2 },
      },
      latestDay: d ? { ...summary(d), prices: priceAgeLine(d) } : null,
      daysLoaded: days().map((x) => ({ day: x.day, version: x.version, root: x.root, sha256: x.sha256, block: x.snapshot.block, mode: x.chain?.mode ?? "dry-run" })),
      ledger: {
        deployed: ledgerLive(),
        address: ledgerLive() ? CONTRACTS.ledger : null,
        deployBlock: ledgerLive() ? CONTRACTS.deployBlock : null,
        deployTx: DEPLOYED.deployTx || null,
        publisher: DEPLOYED.publisher || null,
        creationCodeSha256: CREATION.creationSha256,
        constructor: { permit2: PARAMS.permit2, weth: PARAMS.weth, usdg: PARAMS.usdg, stockFactory: PARAMS.stockFactory, stockProxyCodehash: PARAMS.stockProxyCodehash, layouts: PARAMS.layouts },
        sampleSize: PARAMS.sampleSize,
        maxVersionsPerDay: PARAMS.maxVersions,
        powers: POWERS,
        onChain: chain.live ? { publishedCount: chain.publishedCount, days: chain.days, error: chain.error } : "none: AllowraLedger is not deployed yet",
        teamTransactions: EVIDENCE_TXS,
      },
      sources: ["/spenders", "/spender/<address>", "/address/<address>", "/evidence", "/method", "/api/board", "/api/recount?spender=<address>"],
    },
    30,
  );
}
