"use client";

import Link from "next/link";
import { useState } from "react";
import { shortAddress } from "@/config/brand";
import { usdShort, count } from "@/lib/format";

export type TabData = { id: string; label: string; title: string; text: string; pairs: number; usdE8: string; rows: { spender: string; name: string | null; usdE8: string; pairs: number }[] };

/* Tabs by token family (reference: outlined tab row over a text column and a row of cards). */
export function TokenTabs({ tabs }: { tabs: TabData[] }) {
  const [i, setI] = useState(0);
  const t = tabs[i];
  return (
    <div>
      <div className="tabbar" role="tablist" aria-label="Token families">
        {tabs.map((x, k) => (
          <button key={x.id} type="button" role="tab" id={`tt-${x.id}`} aria-controls={`tp-${x.id}`} aria-selected={k === i} className="tab" onClick={() => setI(k)} data-testid={`ttab-${x.id}`}>
            {x.label}
          </button>
        ))}
      </div>
      {t ? (
        <div key={t.id} id={`tp-${t.id}`} role="tabpanel" aria-labelledby={`tt-${t.id}`} className="tabpane mt-10 grid gap-10 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,2fr)]">
          <div>
            <h3 className="t-h3">{t.title}</h3>
            <p className="mt-4 max-w-[44ch] text-[15px] leading-snug text-[var(--color-ink2)]">{t.text}</p>
            <p className="mt-6 grid grid-cols-2 gap-4">
              <span>
                <span className="t-tiny block text-[var(--color-mute)]">Open pairs</span>
                <span className="t-h4 num mt-1 block">{t.pairs.toLocaleString("en-US")}</span>
              </span>
              <span>
                <span className="t-tiny block text-[var(--color-mute)]">Could be pulled</span>
                <span className="t-h4 num mt-1 block">{usdShort(t.usdE8)}</span>
              </span>
            </p>
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            {t.rows.length ? (
              t.rows.map((r, k) => (
                <Link key={r.spender} href={`/spender/${r.spender}`} className="mcard">
                  <span className="t-tiny text-[var(--color-mute)]">#{k + 1} in {t.label}</span>
                  <span className="t-h4">{usdShort(r.usdE8)}</span>
                  <span className="text-[14px] text-[var(--color-ink2)]">
                    {r.name ? `${r.name}, ` : ""}
                    <span className="mono">{shortAddress(r.spender)}</span>, {count(r.pairs, "pair")}
                  </span>
                  <span className="lnk mt-auto text-[12px]">
                    Spender page <span className="ar">→</span>
                  </span>
                </Link>
              ))
            ) : (
              <p className="text-[14px] text-[var(--color-mute)] sm:col-span-3">No open pairs of this family in the latest day.</p>
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}
