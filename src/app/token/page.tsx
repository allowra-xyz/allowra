import { PageHead } from "@/components/page/PageHead";
import { CaPill } from "@/components/site/CaPill";
import { BRAND, LAUNCHPAD, TOKEN, buyUrl, chartUrl } from "@/config/brand";
import { pageMeta } from "@/lib/seo";

export const metadata = pageMeta({ path: "/token", title: `${BRAND.symbol} | ALLOWRA`, description: `${BRAND.symbol}, the ALLOWRA token on Robinhood Chain: contract address, where it trades, and the token features (Concept).` });

export default function TokenPage() {
  const chart = TOKEN.isLive ? chartUrl(BRAND.ca) : null;
  return (
    <>
      <PageHead label="Token" title={`${BRAND.symbol}, the ALLOWRA token.`} aside={<CaPill testid="ca-pill-token" />}>
        {TOKEN.isLive ? `${BRAND.symbol} is live on Robinhood Chain. The address on this page is the only one.` : `${BRAND.symbol} has not launched yet. Until it does, any token using the name is not ours.`}
      </PageHead>
      <section className="sec sec-white on-light">
        <div className="wrap grid gap-12 lg:grid-cols-2">
          <div>
            <h2 className="t-h3">What runs without it</h2>
            <p className="mt-5 text-[15px] leading-snug text-[var(--color-ink2)]">
              Everything on this site: the board, spender pages, the address check, recounts and every proof. Recording a fault on AllowraLedger costs only gas. {BRAND.name} never needs you to hold{" "}
              {BRAND.symbol}.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <a className="btn btn-dark" href={buyUrl()} target="_blank" rel="noreferrer">
                {TOKEN.isLive ? `Open on ${LAUNCHPAD.name}` : "At launch"}
              </a>
              {chart ? (
                <a className="btn btn-line" href={chart} target="_blank" rel="noreferrer">
                  Chart on DEXTools
                </a>
              ) : null}
            </div>
          </div>
          <div>
            <h2 className="t-h3">
              Token features <span className="chip ml-2 align-middle">Concept</span>
            </h2>
            <ul className="mt-5 grid gap-4 text-[15px] leading-snug text-[var(--color-ink2)]">
              <li className="col-rule">Alerts when a spender you approved gets a new implementation, paid in {BRAND.symbol}.</li>
              <li className="col-rule">An API for the board and per-spender history, paid in {BRAND.symbol}.</li>
              <li className="col-rule">The board itself stays free.</li>
            </ul>
            <p className="mt-6 text-[13px] text-[var(--color-mute)]">Concept means not built. No price, return or value is promised for {BRAND.symbol}.</p>
          </div>
        </div>
      </section>
    </>
  );
}
