"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { shortAddress } from "@/config/brand";
import { usdShort, count } from "@/lib/format";
import { DotArt } from "@/components/home/DotArt";
import { ArrowRight } from "@/components/site/Icons";

export type RailCard = {
  rank: number;
  spender: string;
  name: string | null;
  usdE8: string;
  wallets: number;
  pairs: number;
  unlimitedPairs: number;
  topTokens: string[];
  upgradeable: boolean | null;
  kind: string;
  share: number;
};

/*
 * Carousel of the day's largest spenders (reference: case-study cards with a photo half and a text half, a dark quote card
 * after each, arrow buttons above). Photos become dot figures drawn from the spender's address; the dark card states one
 * measured fact about the same spender.
 */
export function SpenderRail({ cards }: { cards: RailCard[] }) {
  const rail = useRef<HTMLDivElement>(null);
  const [edge, setEdge] = useState({ start: true, end: false });
  useEffect(() => {
    const el = rail.current;
    if (!el) return;
    const on = () => setEdge({ start: el.scrollLeft < 8, end: el.scrollLeft + el.clientWidth > el.scrollWidth - 8 });
    on();
    el.addEventListener("scroll", on, { passive: true });
    return () => el.removeEventListener("scroll", on);
  }, []);
  const move = (dir: number) => {
    const el = rail.current;
    if (!el) return;
    const card = el.querySelector<HTMLElement>("[data-card]");
    el.scrollBy({ left: dir * ((card?.offsetWidth ?? 600) + 12), behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  };
  return (
    <div>
      <div className="wrap mb-8 flex items-end justify-between gap-6">
        <h2 className="t-display max-w-[16ch]" data-reveal>
          The largest spenders of the day.
        </h2>
        <div className="hidden gap-2 sm:flex">
          <button type="button" className="arrowbtn" aria-label="Previous spenders" onClick={() => move(-1)} disabled={edge.start} data-testid="rail-prev">
            <span className="rotate-180">
              <ArrowRight />
            </span>
          </button>
          <button type="button" className="arrowbtn" aria-label="Next spenders" onClick={() => move(1)} disabled={edge.end} data-testid="rail-next">
            <ArrowRight />
          </button>
        </div>
      </div>
      <div className="rail pb-2" ref={rail} data-testid="spender-rail">
        {cards.flatMap((c) => [
          <Link key={c.spender} href={`/spender/${c.spender}`} className="case" data-card>
            <div className="art min-h-[220px]">
              <DotArt seed={c.spender} weight={Math.min(1, 0.25 + c.share)} />
              <span className="chip chip-dark absolute left-3 top-3">#{c.rank}</span>
            </div>
            <div className="flex flex-col p-6">
              <p className="t-tiny text-[var(--color-mute)]">{c.name ?? (c.kind === "wallet" ? "Wallet (no code)" : "Contract")}</p>
              <h3 className="t-h3 mt-3">{usdShort(c.usdE8)} could be pulled</h3>
              <p className="mt-4 text-[15px] leading-snug text-[var(--color-ink2)]">
                {count(c.wallets, "wallet")} approved <span className="mono">{shortAddress(c.spender)}</span> across {count(c.pairs, "open pair")}
                {c.topTokens.length ? `, mostly ${c.topTokens.slice(0, 3).join(", ")}` : ""}.
              </p>
              <span className="lnk mt-auto pt-8">
                Open the spender <span className="ar">→</span>
              </span>
            </div>
          </Link>,
          <div key={`${c.spender}-fact`} className="case-fact" data-card>
            <p className="t-h3 text-[34px]">
              {c.unlimitedPairs > 0 ? `“${c.unlimitedPairs.toLocaleString("en-US")} of ${c.pairs.toLocaleString("en-US")} approvals are unlimited.”` : `“No unlimited approvals among its ${count(c.pairs, "pair")}.”`}
            </p>
            <p className="t-tiny text-white/70">
              {c.upgradeable === null ? "Code facts not read for this spender" : c.upgradeable ? "Upgradeable proxy: its code can change" : "No proxy slot set at the snapshot"}
            </p>
          </div>,
        ])}
      </div>
    </div>
  );
}
