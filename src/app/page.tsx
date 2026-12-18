import Link from "next/link";
import { BRAND } from "@/config/brand";
import { ledgerLive } from "@/config/contracts";
import { HeroRing } from "@/components/site/HeroRing";
import { RecountTopButton } from "@/components/home/HeroActions";
import { RecountPanel, type PanelSpender } from "@/components/home/RecountPanel";
import { SpenderRail, type RailCard } from "@/components/home/SpenderRail";
import { TokenTabs, type TabData } from "@/components/home/TokenTabs";
import { DotArt } from "@/components/home/DotArt";
import { DotWave } from "@/components/home/DotWave";
import { AddressForm } from "@/components/address/AddressForm";
import { boardRows, days, latest, summary } from "@/lib/server/view";
import { dateOfDay, usdShort } from "@/lib/format";
import { HOME_DESCRIPTION, HOME_TITLE, LIMITS, pageMeta } from "@/lib/seo";
import type { DayFile } from "@/lib/day";

export const dynamic = "force-dynamic";
export const metadata = pageMeta({ path: "/", title: HOME_TITLE, description: HOME_DESCRIPTION });

function familyTabs(d: DayFile): TabData[] {
  const fam = (pred: (kind: string, via: number) => boolean) => {
    const by = new Map<string, { usd: bigint; pairs: number }>();
    let pairs = 0;
    let usd = 0n;
    for (const l of d.leaves) {
      if (!pred(d.tokens[l.t].kind, l.v)) continue;
      pairs++;
      usd += BigInt(l.u);
      const s = by.get(l.s) ?? { usd: 0n, pairs: 0 };
      s.usd += BigInt(l.u);
      s.pairs++;
      by.set(l.s, s);
    }
    const names = new Map(d.spenders.map((s) => [s.spender, s.facts?.name ?? null]));
    const rows = [...by.entries()]
      .sort((a, b) => (b[1].usd > a[1].usd ? 1 : b[1].usd < a[1].usd ? -1 : b[1].pairs - a[1].pairs))
      .slice(0, 3)
      .map(([spender, v]) => ({ spender, name: names.get(spender) ?? null, usdE8: v.usd.toString(), pairs: v.pairs }));
    return { pairs, usdE8: usd.toString(), rows };
  };
  const stockCount = d.tokens.filter((t) => t.kind === "stock").length;
  return [
    { id: "stock", label: "Stock tokens", title: "Official stock tokens.", text: `${stockCount} tokens deployed by Robinhood's stock-token factory with its proxy code. A share is priced with its Chainlink feed and the token's own share multiplier.`, ...fam((k, v) => k === "stock" && v === 0) },
    { id: "usdg", label: "USDG", title: "USDG.", text: "Approvals of the USDG dollar token, priced with the USDG / USD Chainlink feed.", ...fam((k, v) => k === "usdg" && v === 0) },
    { id: "weth", label: "WETH", title: "Wrapped ether.", text: "Approvals of WETH, priced with the ETH / USD Chainlink feed.", ...fam((k, v) => k === "weth" && v === 0) },
    { id: "permit2", label: "Permit2", title: "Permit2 allowances.", text: "Allowances kept inside Permit2 for any tracked token. They count only while unexpired and only up to what the wallet approved to Permit2 itself.", ...fam((_k, v) => v === 1) },
  ];
}

export default function Home() {
  const d = latest();
  const s = d ? summary(d) : null;
  const rows = d ? boardRows(d, 12) : [];
  const total = d ? BigInt(d.totals.usdE8) : 0n;
  const weights = rows.slice(0, 5).map((r) => (total > 0n ? Number((BigInt(r.usdE8) * 10_000n) / total) / 10_000 : 0.2));
  const panel: PanelSpender[] = rows.slice(0, 10).map((r) => ({ spender: r.spender, name: r.name, usdE8: r.usdE8, wallets: r.wallets, pairs: r.pairs }));
  const cards: RailCard[] = rows.slice(0, 6).map((r) => ({
    rank: r.rank, spender: r.spender, name: r.name, usdE8: r.usdE8, wallets: r.wallets, pairs: r.pairs, unlimitedPairs: r.unlimitedPairs,
    topTokens: r.topTokens.map((t) => t.symbol), upgradeable: r.upgradeable, kind: r.kind, share: total > 0n ? Number((BigInt(r.usdE8) * 1000n) / total) / 1000 : 0,
  }));
  const recent = days().slice(0, 3);

  return (
    <>
      {/* 1. Hero: black, moving dot ring, heading left, rule + text + one button right (reference hero) */}
      <section className="hero" data-testid="hero">
        <div className="hero-still" aria-hidden="true" style={{ backgroundImage: "url(/art/hero-ring.webp)" }} />
        <HeroRing weights={weights.length ? weights : [0.4, 0.3, 0.2, 0.1]} />
        <div className="wrap relative flex min-h-[inherit] flex-col justify-center pb-24 pt-36 lg:min-h-[861px] lg:pb-16 lg:pt-28">
          <div className="grid items-end gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,0.62fr)] lg:items-start">
            <h1 className="t-display rise max-w-[11.5ch] text-[#f7f7f4]">Approvals stay open. Count what they could pull.</h1>
            <div className="hero-rule rise d2 max-w-[460px] lg:mt-2">
              <p className="text-[17px] leading-snug text-white/90">{BRAND.slogan}</p>
              <div className="mt-6 flex flex-wrap gap-3">
                <RecountTopButton disabled={!d} />
                <Link href="/spenders" className="btn btn-line text-white">
                  Spender board
                </Link>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 2. White: heading left, paragraph right, the working product panel, three ruled columns */}
      <section className="sec sec-white on-light" id="recount">
        <div className="wrap">
          <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,0.62fr)]">
            <h2 className="t-display max-w-[14ch]" data-reveal>
              Open approvals, at one block.
            </h2>
            <p className="max-w-[460px] text-[16px] leading-snug text-[var(--color-ink2)]" data-reveal>
              Wallets approve a spender once and forget it. {BRAND.name} collects approvals of the official stock tokens, USDG and WETH, checks them at a single block, keeps the ones still open, and adds up what each
              spender could transfer right now: the smaller of the allowance and the balance, priced with Chainlink.
            </p>
          </div>
          <div className="mt-14" data-reveal>
            <RecountPanel spenders={panel} block={s?.block ?? null} />
          </div>
          <div className="mt-16 grid gap-10 md:grid-cols-3">
            {[
              ["Spender side", "Counted from the spender.", "Approval lists normally start from one wallet. Here every pair is grouped by the contract that can spend it, so one compromised spender shows its whole reach."],
              ["Pullable now", "Dollars, not allowances.", "An unlimited allowance on an empty wallet is worth nothing today. Each pair counts min(allowance, balance), and Permit2 also caps it by the wallet's approval to Permit2."],
              ["Built to be anchored", ledgerLive() ? "One root per counted day." : "A root per day, contract next.", "A day's leaves hash to one Merkle root tied to the block's state root. Once it is published on AllowraLedger, anyone can prove a leaf or record a fault there."],
            ].map(([k, h, p]) => (
              <div key={k} className="col-rule" data-reveal>
                <p className="t-label text-[var(--color-mute)]">{k}</p>
                <h3 className="t-h4 mt-6">{h}</h3>
                <p className="mt-3 text-[15px] leading-snug text-[var(--color-ink2)]">{p}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* 3. Stone: carousel of the day's largest spenders */}
      <section className="sec sec-stone on-light">
        {cards.length ? (
          <SpenderRail cards={cards} />
        ) : (
          <div className="wrap">
            <h2 className="t-display">The largest spenders of the day.</h2>
            <p className="mt-6 text-[var(--color-mute)]">No day has been counted on this server yet.</p>
          </div>
        )}
        <div className="wrap mt-8">
          <p className="note max-w-[760px]">{LIMITS}</p>
        </div>
      </section>

      {/* 4. White: label, heading, tabs by token family */}
      <section className="sec sec-white on-light">
        <div className="wrap">
          <p className="t-label text-[var(--color-mute)]" data-reveal>
            Tracked tokens
          </p>
          <h2 className="t-display mt-3 max-w-[20ch]" data-reveal>
            Where the open approvals sit.
          </h2>
          <div className="mt-10" data-reveal>
            {d ? <TokenTabs tabs={familyTabs(d)} /> : <p className="text-[var(--color-mute)]">No day has been counted on this server yet.</p>}
          </div>
        </div>
      </section>

      {/* 5. Stone: latest ledger days as cards with dot pictures, one dark button */}
      <section className="sec sec-stone on-light">
        <div className="wrap">
          <div className="flex flex-wrap items-end justify-between gap-6">
            <div>
              <p className="t-label text-[var(--color-mute)]" data-reveal>
                Daily ledger
              </p>
              <h2 className="t-display mt-3" data-reveal>
                Days counted.
              </h2>
            </div>
          </div>
          <div className="mt-10 grid gap-3 md:grid-cols-3">
            {recent.length ? (
              recent.map((x) => {
                const sm = summary(x);
                return (
                  <Link key={x.day} href={`/evidence#day-${x.day}`} className="icard" data-reveal>
                    <div className="art">
                      <DotArt seed={`day-${x.day}`} weight={0.5} variant="grid" />
                    </div>
                    <div className="flex flex-1 flex-col p-5">
                      <p className="t-tiny text-[var(--color-mute)]">
                        {dateOfDay(x.day)} · {sm.mode === "published" ? "published" : "dry run, not on chain"}
                      </p>
                      <h3 className="t-h4 mt-3">
                        {usdShort(sm.totals.usdE8)} across {sm.totals.spenders.toLocaleString("en-US")} spenders
                      </h3>
                      <p className="mt-3 text-[14px] leading-snug text-[var(--color-ink2)]">
                        {sm.leafCount.toLocaleString("en-US")} open pairs from {sm.totals.wallets.toLocaleString("en-US")} wallets at block {sm.block.toLocaleString("en-US")}. Root <span className="mono">{sm.root?.slice(0, 10)}…</span>
                      </p>
                      <span className="lnk mt-auto pt-6">
                        Evidence <span className="ar">→</span>
                      </span>
                    </div>
                  </Link>
                );
              })
            ) : (
              <p className="text-[var(--color-mute)] md:col-span-3">No day has been counted on this server yet.</p>
            )}
          </div>
          <div className="mt-10 flex justify-center">
            <Link href="/evidence" className="btn btn-dark">
              Open the evidence
            </Link>
          </div>
        </div>
      </section>

      {/* 6. White: picture left, text right (reference: careers block) */}
      <section className="sec sec-white on-light">
        <div className="wrap grid items-center gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
          <div className="art aspect-[4/3] overflow-hidden rounded-[6px]" data-reveal>
            <DotArt seed="your-wallet" weight={0.9} variant="ring" />
          </div>
          <div className="max-w-[520px]" data-reveal>
            <p className="t-label text-[var(--color-mute)]">Your wallet</p>
            <h2 className="t-display mt-3">Which spenders can reach yours?</h2>
            <p className="mt-5 text-[16px] leading-snug text-[var(--color-ink2)]">
              Paste any address to see its open approvals in the latest day, each one read again live from the token contract. {BRAND.name} does not revoke for you; only your own wallet can, with a
              transaction you sign there.
            </p>
            <div className="mt-8">
              <AddressForm />
            </div>
          </div>
        </div>
      </section>

      {/* 7. Closing band: giant heading over a moving dot wave */}
      <section className="sec-night relative isolate overflow-hidden">
        <DotWave />
        <div className="wrap relative grid gap-10 py-28 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,0.7fr)] lg:items-end lg:py-36">
          <h2 className="t-giant max-w-[9ch]" data-reveal>
            Count before you sign.
          </h2>
          <div className="max-w-[420px]" data-reveal>
            <p className="text-[16px] leading-snug text-white/85">
              The spender board shows how much of the approval history has been read. It is free and needs no wallet. {s ? `Latest count: block ${s.block.toLocaleString("en-US")}.` : ""}
            </p>
            <div className="mt-6 flex flex-wrap gap-3">
              <Link href="/spenders" className="btn btn-white">
                Open the board
              </Link>
              <Link href="/method" className="btn btn-line text-white">
                Method
              </Link>
            </div>
          </div>
        </div>
      </section>
    </>
  );
}
