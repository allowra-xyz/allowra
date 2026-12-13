import { BRAND, CHAIN, hasGithub } from "@/config/brand";
import { CONTRACTS, ledgerLive, ledgerSentence, PARAMS } from "@/config/contracts";
import { latest, summary } from "@/lib/server/view";
import { LIMITS } from "@/lib/seo";

export const dynamic = "force-dynamic";

export function GET() {
  const d = latest();
  const s = d ? summary(d) : null;
  const lines = [
    `# ${BRAND.name}`,
    "",
    `> ${BRAND.slogan}`,
    "",
    BRAND.description,
    "",
    ledgerSentence(),
    "",
    "## Counting",
    "- Tracked: official Robinhood stock tokens (factory " + PARAMS.stockFactory + ", proxy code hash " + PARAMS.stockProxyCodehash + "), USDG " + PARAMS.usdg + ", WETH " + PARAMS.weth + ", and Permit2 allowances (" + PARAMS.permit2 + ").",
    "- Open: ERC-20 allowance > 0; Permit2 amount > 0 and not expired at the snapshot block.",
    "- Pullable: min(allowance, balance); Permit2 also capped by the owner's approval to Permit2.",
    "- Dollars: Chainlink feeds read at the snapshot block; tokens without a feed count $0.",
    `- ${LIMITS}`,
    "",
    "## Latest day",
    s ? `- ${s.date}, block ${s.block}, ${s.leafCount} open pairs, ${s.totals.spenders} spenders, root ${s.root}, ${s.mode === "published" ? "published on chain" : "keeper dry run, not published"}` : "- none loaded",
    "",
    "## Contract",
    ledgerLive() ? `- AllowraLedger ${CONTRACTS.ledger} on ${CHAIN.name} (${CHAIN.id})` : `- AllowraLedger: not deployed yet (${CHAIN.name}, chain id ${CHAIN.id})`,
    "",
    "## Pages",
    `- ${BRAND.url}/spenders: spender board`,
    `- ${BRAND.url}/spender/<address>: one spender`,
    `- ${BRAND.url}/address/<address>: one wallet's open approvals`,
    `- ${BRAND.url}/evidence: days, roots, contract, powers`,
    `- ${BRAND.url}/method: method`,
    `- ${BRAND.url}/api/proof: machine-readable claims`,
    "",
    `Token: ${BRAND.symbol}${BRAND.ca && BRAND.ca !== "TBA" ? ` ${BRAND.ca}` : " (not launched)"}. The site never needs the token.`,
    ...(BRAND.hasX ? [`X: ${BRAND.x}`] : []),
    ...(hasGithub ? [`Source: ${BRAND.github}`] : []),
  ];
  return new Response(lines.join("\n") + "\n", { headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "public, s-maxage=300" } });
}
