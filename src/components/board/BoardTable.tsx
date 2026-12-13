"use client";

import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { shortAddress } from "@/config/brand";
import { usdShort, count } from "@/lib/format";

export type BoardRowLite = {
  rank: number;
  spender: string;
  name: string | null;
  usdE8: string;
  wallets: number;
  pairs: number;
  unlimitedPairs: number;
  permit2Pairs: number;
  topTokens: { symbol: string; address: string; usdE8: string; pairs: number }[];
  kind: "contract" | "wallet" | "unknown";
  upgradeable: boolean | null;
  adminIsWallet: boolean | null;
};

type Sort = "usd" | "wallets" | "pairs" | "unlimited";

/* The spender board: sortable, filterable, each row opens the spender page. Fits 360 px without sideways scrolling (columns fold). */
export function BoardTable({ rows }: { rows: BoardRowLite[] }) {
  const router = useRouter();
  const [q, setQ] = useState("");
  const [sort, setSort] = useState<Sort>("usd");
  const [shown, setShown] = useState(50);
  const list = useMemo(() => {
    const f = q.trim().toLowerCase();
    const r = rows.filter((x) => !f || x.spender.includes(f) || (x.name ?? "").toLowerCase().includes(f) || x.topTokens.some((t) => t.symbol.toLowerCase() === f));
    const key = (x: BoardRowLite) => (sort === "usd" ? Number(BigInt(x.usdE8) / 1000n) : sort === "wallets" ? x.wallets : sort === "pairs" ? x.pairs : x.unlimitedPairs);
    return [...r].sort((a, b) => key(b) - key(a));
  }, [rows, q, sort]);
  const head = (k: Sort, label: string, cls = "r") => (
    <th className={cls}>
      <button type="button" className={`t-tiny ${sort === k ? "text-[var(--color-ink)] underline underline-offset-4" : ""}`} onClick={() => setSort(k)} aria-pressed={sort === k}>
        {label}
      </button>
    </th>
  );
  return (
    <div>
      <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <input className="field sm:max-w-[360px]" placeholder="Filter by address, name or token symbol" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Filter spenders" data-testid="board-filter" />
        <p className="text-[13px] text-[var(--color-mute)]">
          {list.length.toLocaleString("en-US")} spenders{q ? " match" : ""}
        </p>
      </div>
      <table className="tbl" data-testid="board-table">
        <thead>
          <tr>
            <th className="w-[44px]">#</th>
            <th>Spender</th>
            {head("usd", "Could pull")}
            {head("wallets", "Wallets", "r hidden sm:table-cell")}
            {head("pairs", "Pairs", "r hidden md:table-cell")}
            {head("unlimited", "Unlimited", "r hidden lg:table-cell")}
            <th className="hidden xl:table-cell">Top tokens</th>
            <th className="hidden md:table-cell">Code</th>
          </tr>
        </thead>
        <tbody>
          {list.slice(0, shown).map((r) => (
            <tr key={r.spender} className="rowlink" onClick={() => router.push(`/spender/${r.spender}`)}>
              <td className="mono text-[var(--color-mute)]">{r.rank}</td>
              <td className="min-w-0">
                <a href={`/spender/${r.spender}`} className="block font-semibold hover:underline" onClick={(e) => e.stopPropagation()}>
                  {r.name ?? shortAddress(r.spender)}
                </a>
                <span className="mono block text-[12px] text-[var(--color-mute)]">{r.name ? shortAddress(r.spender) : r.kind === "wallet" ? "no code" : r.kind === "contract" ? "contract" : ""}</span>
                <span className="block text-[12px] text-[var(--color-mute)] sm:hidden">{count(r.wallets, "wallet")}</span>
              </td>
              <td className="r num font-semibold">{usdShort(r.usdE8)}</td>
              <td className="r num hidden sm:table-cell">{r.wallets.toLocaleString("en-US")}</td>
              <td className="r num hidden md:table-cell">{r.pairs.toLocaleString("en-US")}</td>
              <td className="r num hidden lg:table-cell">{r.unlimitedPairs.toLocaleString("en-US")}</td>
              <td className="hidden text-[13px] xl:table-cell">{r.topTokens.map((t) => t.symbol).join(", ")}</td>
              <td className="hidden md:table-cell">
                {r.upgradeable ? <span className="chip">proxy</span> : null}
                {r.adminIsWallet ? <span className="chip ml-1">admin wallet</span> : null}
                {r.kind === "wallet" ? <span className="chip">no code</span> : null}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {shown < list.length ? (
        <div className="mt-6 flex justify-center">
          <button type="button" className="btn btn-line" onClick={() => setShown((n) => n + 100)}>
            Show more
          </button>
        </div>
      ) : null}
    </div>
  );
}
