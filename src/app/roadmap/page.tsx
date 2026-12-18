import { PageHead } from "@/components/page/PageHead";
import { ledgerLive } from "@/config/contracts";
import { pageMeta } from "@/lib/seo";

export const metadata = pageMeta({ path: "/roadmap", title: "Roadmap | ALLOWRA", description: "What ALLOWRA runs today and what is planned, labelled as planned." });

export default function RoadmapPage() {
  const now: [string, string][] = [
    ["Spender board", "Spenders of the tracked tokens found so far, ranked by the dollars they could pull at the snapshot block."],
    ["Spender pages", "Wallets, tokens, largest pairs, and ERC-1967 slots read live next to the snapshot values."],
    ["Address check", "Open approvals of any wallet, each read again live."],
    ["Recount a spender", "20 random leaves checked in the browser: header hash, Merkle path, token reads, storage proofs."],
    ["Daily keeper", "A full count at one block with Merkle root and storage proofs for the 16 randomly drawn leaves; a day stays a dry run until its root is published."],
    ["AllowraLedger", ledgerLive() ? "Deployed and verified: it takes daily roots, random checks and faults. Published days are listed on /evidence." : "Written and tested (hostile, fuzz and fork tests); deployment is the next step."],
  ];
  const planned: [string, string][] = [
    ["Seven published days", "The first week of roots on chain, each with its 16 random leaves proven, plus one test fault recorded on purpose and shown on /evidence."],
    ["Implementation-change alerts", "A message when a spender you approved gets new code. Token features (Concept)."],
    ["Spender API", "The board and per-spender history as an API. Token features (Concept)."],
    ["More tokens", "Other widely held tokens on Robinhood Chain, each with a verified storage layout before it is added."],
  ];
  return (
    <>
      <PageHead label="Roadmap" title="Running now, and planned.">
        Planned means planned: nothing in the second list runs yet.
      </PageHead>
      <section className="sec sec-white on-light">
        <div className="wrap grid gap-14 lg:grid-cols-2">
          <div>
            <p className="t-label text-[var(--color-mute)]">Running now</p>
            <ul className="mt-6 grid gap-6">
              {now.map(([h, p]) => (
                <li key={h} className="col-rule" data-reveal>
                  <h2 className="t-h4">{h}</h2>
                  <p className="mt-2 text-[15px] leading-snug text-[var(--color-ink2)]">{p}</p>
                </li>
              ))}
            </ul>
          </div>
          <div>
            <p className="t-label text-[var(--color-mute)]">Planned</p>
            <ul className="mt-6 grid gap-6">
              {planned.map(([h, p]) => (
                <li key={h} className="col-rule" data-reveal>
                  <h2 className="t-h4">
                    {h} <span className="chip ml-2 align-middle">planned</span>
                  </h2>
                  <p className="mt-2 text-[15px] leading-snug text-[var(--color-ink2)]">{p}</p>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </section>
    </>
  );
}
