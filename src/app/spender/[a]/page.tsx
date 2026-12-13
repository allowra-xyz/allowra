import Link from "next/link";
import { notFound } from "next/navigation";
import { explorerAddress, isAddress, shortAddress } from "@/config/brand";
import { PageHead } from "@/components/page/PageHead";
import { LiveCode } from "@/components/spender/LiveCode";
import { RecountPanel } from "@/components/home/RecountPanel";
import { latest, leavesOf, spenderHistory, spenderOf } from "@/lib/server/view";
import { age, dateOfDay, units, usd8, usdShort, count } from "@/lib/format";
import { LIMITS, pageMeta } from "@/lib/seo";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ a: string }> }) {
  const a = (await params).a.toLowerCase();
  return pageMeta({ path: `/spender/${a}`, title: `Spender ${shortAddress(a)} | ALLOWRA`, description: `Open approvals to ${a} on Robinhood Chain: wallets, tokens, dollars it could pull, and whether its code can change.` });
}

export default async function SpenderPage({ params }: { params: Promise<{ a: string }> }) {
  const a = (await params).a.toLowerCase();
  if (!isAddress(a)) notFound();
  const d = latest();
  const hit = d ? spenderOf(d, a) : null;
  const s = hit?.s ?? null;
  const pairs = d && s ? leavesOf(d, (l) => l.s === a, 100_000).sort((x, y) => (BigInt(y.u) > BigInt(x.u) ? 1 : BigInt(y.u) < BigInt(x.u) ? -1 : 0)) : [];
  const history = spenderHistory(a);
  return (
    <>
      <PageHead
        label={hit ? `Spender #${hit.rank}` : "Spender"}
        title={s ? `${usdShort(s.usdE8)} could be pulled.` : "No open approvals counted."}
        aside={
          <dl className="grid gap-2 text-[13.5px]">
            <div className="grid grid-cols-[84px_minmax(0,1fr)] gap-3">
              <dt className="t-tiny pt-0.5 text-white/60">Address</dt>
              <dd className="mono break-all">
                <a className="tlink" href={explorerAddress(a)} target="_blank" rel="noreferrer">
                  {a}
                </a>
              </dd>
            </div>
            {s?.facts?.name ? (
              <div className="grid grid-cols-[84px_minmax(0,1fr)] gap-3">
                <dt className="t-tiny pt-0.5 text-white/60">name()</dt>
                <dd>{s.facts.name}</dd>
              </div>
            ) : null}
            {s ? (
              <div className="grid grid-cols-[84px_minmax(0,1fr)] gap-3">
                <dt className="t-tiny pt-0.5 text-white/60">Counted</dt>
                <dd>
                  {count(s.wallets, "wallet")} · {count(s.pairs, "pair")} · {s.unlimitedPairs.toLocaleString("en-US")} unlimited · {s.permit2Pairs.toLocaleString("en-US")} through Permit2
                </dd>
              </div>
            ) : null}
            {d ? (
              <div className="grid grid-cols-[84px_minmax(0,1fr)] gap-3">
                <dt className="t-tiny pt-0.5 text-white/60">Snapshot</dt>
                <dd>
                  {dateOfDay(d.day)}, block {d.snapshot.block.toLocaleString("en-US")}
                </dd>
              </div>
            ) : null}
          </dl>
        }
      >
        {s ? "The dollars are what this address could transfer from the wallets below at the snapshot block, if its code or keys allowed it: the smaller of each allowance and balance, priced with Chainlink." : "This address has no open approval of a tracked token in the latest day file. Its code facts below are still read live."}
      </PageHead>

      {s ? (
        <section className="sec sec-white on-light">
          <div className="wrap">
            <h2 className="t-h3">By token</h2>
            <table className="tbl mt-6" data-testid="spender-tokens">
              <thead>
                <tr>
                  <th>Token</th>
                  <th className="r">Pairs</th>
                  <th className="r hidden sm:table-cell">Pullable</th>
                  <th className="r">Dollars</th>
                  <th className="hidden md:table-cell">Price (Chainlink)</th>
                </tr>
              </thead>
              <tbody>
                {s.tokens.map((t) => {
                  const tk = d!.tokens[t.t];
                  return (
                    <tr key={tk.address}>
                      <td>
                        <a className="font-semibold hover:underline" href={explorerAddress(tk.address)} target="_blank" rel="noreferrer">
                          {tk.symbol}
                        </a>
                        <span className="block text-[12px] text-[var(--color-mute)]">{tk.name}</span>
                      </td>
                      <td className="r num">{t.pairs.toLocaleString("en-US")}</td>
                      <td className="r mono hidden text-[13px] sm:table-cell">{units(t.effective, tk.decimals, 2)}</td>
                      <td className="r num font-semibold">{usdShort(t.usdE8)}</td>
                      <td className="hidden text-[13px] md:table-cell">
                        {tk.priceE8 ? (
                          <>
                            {usd8(tk.priceE8)} <span className="text-[var(--color-mute)]">· {tk.feedDescription ?? tk.feedName} · {age(tk.ageSec)} old</span>
                          </>
                        ) : (
                          <span className="text-[var(--color-mute)]">no feed: counted as $0</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}

      <section className="sec sec-stone on-light">
        <div className="wrap grid gap-10 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)]">
          <div>
            <p className="t-label text-[var(--color-mute)]">Code</p>
            <h2 className="t-h3 mt-3">Can its code change?</h2>
            <p className="mt-4 max-w-[44ch] text-[15px] leading-snug text-[var(--color-ink2)]">
              A spender behind an upgradeable proxy can be given new code by its admin. If that admin is a single wallet, one key decides what the spender may do with every approval below.
            </p>
          </div>
          <div className="panel p-2">
            <LiveCode spender={a} snap={s?.facts ?? null} />
          </div>
        </div>
      </section>

      {s ? (
        <section className="sec sec-white on-light">
          <div className="wrap">
            <h2 className="t-h3">Recount this spender</h2>
            <p className="mt-3 max-w-[60ch] text-[15px] text-[var(--color-ink2)]">20 of its pairs, picked at random in your browser, hashed up to the day&apos;s root and read again from the token contracts.</p>
            <div className="mt-8">
              <RecountPanel spenders={[{ spender: a, name: s.facts?.name ?? null, usdE8: s.usdE8, wallets: s.wallets, pairs: s.pairs }]} block={d?.snapshot.block ?? null} />
            </div>
          </div>
        </section>
      ) : null}

      {s ? (
        <section className="sec sec-white on-light pt-0">
          <div className="wrap">
            <h2 className="t-h3">Largest pairs</h2>
            <table className="tbl mt-6" data-testid="spender-pairs">
              <thead>
                <tr>
                  <th>Wallet</th>
                  <th>Token</th>
                  <th className="r hidden sm:table-cell">Allowance</th>
                  <th className="r hidden md:table-cell">Balance</th>
                  <th className="r">Dollars</th>
                </tr>
              </thead>
              <tbody>
                {pairs.slice(0, 100).map((p) => (
                  <tr key={p.index}>
                    <td className="mono text-[12.5px]">
                      <Link className="tlink" href={`/address/${p.o}`}>
                        {shortAddress(p.o)}
                      </Link>
                    </td>
                    <td>
                      {p.token.symbol}
                      {p.v === 1 ? <span className="chip ml-1">Permit2</span> : null}
                    </td>
                    <td className="r mono hidden text-[12.5px] sm:table-cell">{units(p.a, p.token.decimals, 2)}</td>
                    <td className="r mono hidden text-[12.5px] md:table-cell">{units(p.b, p.token.decimals, 2)}</td>
                    <td className="r num">{usdShort(p.u)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {pairs.length > 100 ? <p className="mt-4 text-[13px] text-[var(--color-mute)]">The 100 largest of {pairs.length.toLocaleString("en-US")} pairs. The full list is in the day file.</p> : null}
          </div>
        </section>
      ) : null}

      {history.length > 1 ? (
        <section className="sec sec-stone on-light">
          <div className="wrap">
            <h2 className="t-h3">Day by day</h2>
            <table className="tbl mt-6">
              <thead>
                <tr>
                  <th>Day</th>
                  <th className="r">Dollars</th>
                  <th className="r">Wallets</th>
                  <th className="hidden sm:table-cell">Implementation</th>
                </tr>
              </thead>
              <tbody>
                {history.map((h) => (
                  <tr key={h.day}>
                    <td>{h.date}</td>
                    <td className="r num">{usdShort(h.usdE8)}</td>
                    <td className="r num">{h.wallets.toLocaleString("en-US")}</td>
                    <td className="mono hidden text-[12.5px] sm:table-cell">{h.implementation ? shortAddress(h.implementation) : "none"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}

      <section className="sec sec-white on-light pt-0">
        <div className="wrap">
          <p className="note max-w-[760px]">{LIMITS}</p>
        </div>
      </section>
    </>
  );
}
