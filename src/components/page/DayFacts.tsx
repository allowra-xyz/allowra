import type { DaySummary } from "@/lib/server/view";
import { dateOfDay, usdShort, utc, age } from "@/lib/format";
import { explorerTx } from "@/config/brand";
import { ledgerLive } from "@/config/contracts";

/* The facts of one day, one line each; used in page heads. */
export function DayFacts({ s, prices, index }: { s: DaySummary; prices?: { priced: number; tokens: number; medianAge: number | null; maxAge: number | null }; index?: { targets: number; complete: number; blockShare: number } | null }) {
  const rows: [string, React.ReactNode][] = [
    ["Day", `${dateOfDay(s.day)} (version ${s.version})`],
    ["Snapshot", `block ${s.block.toLocaleString("en-US")}, ${utc(s.timestamp)}`],
    ["Total", `${usdShort(s.totals.usdE8)} · ${s.totals.spenders.toLocaleString("en-US")} spenders · ${s.totals.wallets.toLocaleString("en-US")} wallets · ${s.leafCount.toLocaleString("en-US")} pairs. A balance approved to several spenders counts once per spender, so the total is not money held in one place.`],
    ["Root", <span key="r" className="mono break-all">{s.root}</span>],
    [
      "Status",
      s.mode === "published" ? (
        s.publishTx ? (
          <a key="p" className="tlink" href={explorerTx(s.publishTx)} target="_blank" rel="noreferrer">
            published on chain
          </a>
        ) : (
          "published on chain"
        )
      ) : (
        `keeper dry run, not published ${ledgerLive() ? "on AllowraLedger" : "(the contract is not deployed yet)"}`
      ),
    ],
  ];
  if (prices) rows.push(["Prices", `${prices.priced} of ${prices.tokens} tokens priced by Chainlink; median feed age ${age(prices.medianAge)}, oldest ${age(prices.maxAge)}`]);
  if (index) rows.push(["Index", `${index.complete} of ${index.targets} token event histories read in full; ${(index.blockShare * 100).toFixed(1)}% of all blocks covered`]);
  return (
    <dl className="grid gap-2 text-[13.5px]">
      {rows.map(([k, v]) => (
        <div key={k} className="grid grid-cols-[84px_minmax(0,1fr)] gap-3">
          <dt className="t-tiny pt-0.5 text-white/60">{k}</dt>
          <dd className="text-white/90">{v}</dd>
        </div>
      ))}
    </dl>
  );
}
