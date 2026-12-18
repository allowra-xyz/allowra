import { PageHead } from "@/components/page/PageHead";
import { DayFacts } from "@/components/page/DayFacts";
import { BoardTable } from "@/components/board/BoardTable";
import { boardRows, latest, priceAgeLine, summary } from "@/lib/server/view";
import { LIMITS, pageMeta } from "@/lib/seo";

export const dynamic = "force-dynamic";
export const metadata = pageMeta({ path: "/spenders", title: "Spender board | ALLOWRA", description: "Spenders with open approvals of the official stock tokens, USDG and WETH on Robinhood Chain, ranked by the dollars they could pull at the snapshot block." });

export default function SpendersPage() {
  const d = latest();
  const s = d ? summary(d) : null;
  return (
    <>
      <PageHead label="Spender board" title="Who could pull what, at one block." aside={s && d ? <DayFacts s={s} prices={priceAgeLine(d)} index={d.index} /> : <p className="text-white/80">No day has been counted on this server yet.</p>}>
        Each row is one spender: the wallets that approved it, its open pairs, and the dollars it could transfer at the snapshot block. The board is the day file whose leaves hash to the root shown.
      </PageHead>
      <section className="sec sec-white on-light">
        <div className="wrap">
          {d ? <BoardTable rows={boardRows(d, 5000)} /> : <p className="text-[var(--color-mute)]">Nothing to show yet.</p>}
          <p className="note mt-10 max-w-[760px]">{LIMITS}</p>
        </div>
      </section>
    </>
  );
}
