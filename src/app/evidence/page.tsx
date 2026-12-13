import { CHAIN, explorerAddress, explorerTx } from "@/config/brand";
import { CONTRACTS, DEPLOYED, EVIDENCE_TXS, PARAMS, POWERS, ledgerLive } from "@/config/contracts";
import { CREATION } from "@/lib/abi";
import { PageHead } from "@/components/page/PageHead";
import { LeafCheck } from "@/components/evidence/LeafCheck";
import { LedgerActions } from "@/components/evidence/LedgerActions";
import { ledgerState } from "@/lib/server/ledger";
import { days, latest, summary } from "@/lib/server/view";
import { dateOfDay, usdShort, utc } from "@/lib/format";
import { rpc } from "@/lib/feeds/rpc";
import { LIMITS, pageMeta } from "@/lib/seo";

export const dynamic = "force-dynamic";
export const metadata = pageMeta({ path: "/evidence", title: "Evidence | ALLOWRA", description: "Days counted, their roots and state roots, the AllowraLedger contract, its powers, random checks, faults and the team's transactions with gas read from receipts." });

async function receiptGas(hash: string) {
  try {
    const r = await rpc<{ gasUsed: string; effectiveGasPrice: string; blockNumber: string; status: string } | null>("eth_getTransactionReceipt", [hash]);
    return r ? { gas: Number(BigInt(r.gasUsed)), block: Number(BigInt(r.blockNumber)), ok: r.status === "0x1" } : null;
  } catch {
    return null;
  }
}

export default async function EvidencePage() {
  const list = days();
  const d = latest();
  const chain = await ledgerState();
  const txs = await Promise.all(EVIDENCE_TXS.map(async (t) => ({ ...t, r: await receiptGas(t.hash) })));
  return (
    <>
      <PageHead
        label="Evidence"
        title="Every number, and what backs it."
        aside={
          <dl className="grid gap-2 text-[13.5px]">
            <div className="grid grid-cols-[96px_minmax(0,1fr)] gap-3">
              <dt className="t-tiny pt-0.5 text-white/60">Contract</dt>
              <dd>
                {ledgerLive() ? (
                  <a className="tlink mono break-all" href={explorerAddress(CONTRACTS.ledger)} target="_blank" rel="noreferrer">
                    {CONTRACTS.ledger}
                  </a>
                ) : (
                  "AllowraLedger is written and tested, not deployed yet"
                )}
              </dd>
            </div>
            <div className="grid grid-cols-[96px_minmax(0,1fr)] gap-3">
              <dt className="t-tiny pt-0.5 text-white/60">Code sha256</dt>
              <dd className="mono break-all">{CREATION.creationSha256}</dd>
            </div>
            <div className="grid grid-cols-[96px_minmax(0,1fr)] gap-3">
              <dt className="t-tiny pt-0.5 text-white/60">Days loaded</dt>
              <dd>
                {list.length} ({list.filter((x) => x.chain?.mode === "published").length} published on chain)
              </dd>
            </div>
          </dl>
        }
      >
        The day files below are the board. Each one hashes to the root and file hash shown; once the contract is live, the same two numbers sit on chain and anyone can prove a leaf against the
        block&apos;s state root or record a fault.
      </PageHead>

      <section className="sec sec-white on-light">
        <div className="wrap">
          <h2 className="t-h3">Days</h2>
          {list.length ? (
            <table className="tbl mt-6" data-testid="days-table">
              <thead>
                <tr>
                  <th>Day</th>
                  <th className="hidden sm:table-cell">Block</th>
                  <th className="r">Total</th>
                  <th className="r hidden md:table-cell">Pairs</th>
                  <th className="hidden lg:table-cell">Root</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {list.map((x) => {
                  const s = summary(x);
                  const onChain = chain.live ? chain.days.find((c) => c.day === x.day) : null;
                  return (
                    <tr key={x.day} id={`day-${x.day}`}>
                      <td>
                        {dateOfDay(x.day)}
                        <span className="block text-[12px] text-[var(--color-mute)]">{utc(s.timestamp)}</span>
                      </td>
                      <td className="mono hidden text-[12.5px] sm:table-cell">{s.block.toLocaleString("en-US")}</td>
                      <td className="r num">{usdShort(s.totals.usdE8)}</td>
                      <td className="r num hidden md:table-cell">{s.leafCount.toLocaleString("en-US")}</td>
                      <td className="mono hidden text-[12px] lg:table-cell">
                        {s.root?.slice(0, 18)}…<span className="block text-[var(--color-mute)]">file {s.sha256.slice(0, 18)}…</span>
                      </td>
                      <td>
                        {!s.treeOk ? (
                          <span className="chip chip-bad">root mismatch</span>
                        ) : s.mode === "published" ? (
                          onChain && onChain.root === s.root ? (
                            <span className="chip chip-neon">on chain{onChain.faults ? `, ${onChain.faults} faults` : ""}</span>
                          ) : (
                            <span className="chip">published</span>
                          )
                        ) : (
                          <span className="chip">dry run</span>
                        )}
                        {s.publishTx ? (
                          <a className="tlink ml-2 text-[12px]" href={explorerTx(s.publishTx)} target="_blank" rel="noreferrer">
                            tx
                          </a>
                        ) : null}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          ) : (
            <p className="mt-4 text-[var(--color-mute)]">No day has been counted on this server yet.</p>
          )}
          {list.some((x) => x.chain?.mode !== "published") ? (
            <p className="note mt-6 max-w-[760px]">
              A dry run is the keeper&apos;s full count at a real block with real values, written to a file but not published: the contract is not deployed yet, so nobody can challenge it on chain.
            </p>
          ) : null}
        </div>
      </section>

      <section className="sec sec-stone on-light" id="check">
        <div className="wrap grid gap-10 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)]">
          <div>
            <p className="t-label text-[var(--color-mute)]">In your browser</p>
            <h2 className="t-h3 mt-3">Check a leaf.</h2>
            <p className="mt-4 max-w-[44ch] text-[15px] leading-snug text-[var(--color-ink2)]">
              The block header is hashed here and its state root compared; the leaf is hashed up its Merkle path; its values are read from the token contract; and if the day file carries its storage
              proof, the proof is walked down from the state root.
            </p>
          </div>
          <div className="panel p-5">{d && d.root ? <LeafCheck day={d.day} leafCount={d.leafCount} proven={Object.keys(d.proofs ?? {}).map(Number).sort((a, b) => a - b)} /> : <p className="text-[var(--color-mute)]">No day loaded.</p>}</div>
        </div>
      </section>

      <section className="sec sec-white on-light">
        <div className="wrap grid gap-12 lg:grid-cols-2">
          <div>
            <h2 className="t-h3">The contract</h2>
            <table className="tbl mt-6 text-[13px]">
              <tbody>
                <tr>
                  <td className="t-tiny text-[var(--color-mute)]">Chain</td>
                  <td>
                    {CHAIN.name} ({CHAIN.id})
                  </td>
                </tr>
                <tr>
                  <td className="t-tiny text-[var(--color-mute)]">Address</td>
                  <td className="mono break-all">{ledgerLive() ? CONTRACTS.ledger : "not deployed"}</td>
                </tr>
                {DEPLOYED.deployTx ? (
                  <tr>
                    <td className="t-tiny text-[var(--color-mute)]">Deploy tx</td>
                    <td className="mono break-all">
                      <a className="tlink" href={explorerTx(DEPLOYED.deployTx)} target="_blank" rel="noreferrer">
                        {DEPLOYED.deployTx}
                      </a>
                    </td>
                  </tr>
                ) : null}
                <tr>
                  <td className="t-tiny text-[var(--color-mute)]">Publisher</td>
                  <td className="mono break-all">{DEPLOYED.publisher || "set at deploy"}</td>
                </tr>
                <tr>
                  <td className="t-tiny text-[var(--color-mute)]">Stock rule</td>
                  <td className="mono break-all text-[12px]">
                    codehash {PARAMS.stockProxyCodehash}, factory {PARAMS.stockFactory}
                  </td>
                </tr>
                <tr>
                  <td className="t-tiny text-[var(--color-mute)]">Random check</td>
                  <td>
                    {PARAMS.sampleSize} leaves per day, picked by the hash of the block after publication; at most {PARAMS.maxVersions} versions per day, a new one only after a fault
                  </td>
                </tr>
              </tbody>
            </table>
            <div className="mt-8">
              <LedgerActions day={chain.live && chain.days[0] ? chain.days[0].day : null} />
            </div>
          </div>
          <div>
            <h2 className="t-h3">Powers</h2>
            <ul className="mt-6 grid gap-4 text-[14.5px] leading-snug text-[var(--color-ink2)]">
              {POWERS.map((p) => (
                <li key={p} className="col-rule">
                  {p}
                </li>
              ))}
            </ul>
          </div>
        </div>
      </section>

      <section className="sec sec-stone on-light">
        <div className="wrap">
          <h2 className="t-h3">Team transactions</h2>
          {txs.length ? (
            <table className="tbl mt-6">
              <thead>
                <tr>
                  <th>Transaction</th>
                  <th>What it shows</th>
                  <th className="r">Gas used</th>
                </tr>
              </thead>
              <tbody>
                {txs.map((t) => (
                  <tr key={t.hash}>
                    <td className="mono text-[12px]">
                      <a className="tlink" href={explorerTx(t.hash)} target="_blank" rel="noreferrer">
                        {t.hash.slice(0, 14)}…
                      </a>
                    </td>
                    <td>{t.what}</td>
                    <td className="r num">{t.r ? t.r.gas.toLocaleString("en-US") : "not readable"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p className="mt-4 max-w-[60ch] text-[15px] text-[var(--color-ink2)]">
              None yet. Deployment, the first published day, a drawn random check, proven leaves and one test fault will be listed here with the gas each used, read from its receipt.
            </p>
          )}
          <p className="note mt-10 max-w-[760px]">{LIMITS}</p>
        </div>
      </section>
    </>
  );
}
