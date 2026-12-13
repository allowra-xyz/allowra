"use client";

import { useState } from "react";
import { BRAND, TOKEN, explorerToken } from "@/config/brand";
import { CheckIcon, CopyIcon } from "@/components/site/Icons";

/* The token address, copyable. Before launch it says TBA and copies nothing. */
export function CaPill({ testid = "ca-pill", tone = "dark" }: { testid?: string; tone?: "dark" | "light" }) {
  const [done, setDone] = useState(false);
  const live = TOKEN.isLive;
  const shell = tone === "dark" ? "border-white/25 bg-white/5 text-white" : "border-[var(--color-rule)] bg-white text-[var(--color-ink)]";
  return (
    <div className={`flex min-w-0 items-center gap-2 rounded border py-1.5 pl-3 pr-1.5 ${shell}`} data-testid={testid}>
      <span className="t-tiny shrink-0 opacity-70">{BRAND.symbol} CA</span>
      <span className="mono min-w-0 flex-1 text-[12.5px] [overflow-wrap:anywhere]">{live ? BRAND.ca : "TBA (not launched yet)"}</span>
      {live ? (
        <>
          <button
            type="button"
            className="qs-iconbtn"
            aria-label="Copy token address"
            onClick={() => {
              navigator.clipboard?.writeText(BRAND.ca).then(() => {
                setDone(true);
                setTimeout(() => setDone(false), 1500);
              });
            }}
          >
            {done ? <CheckIcon size={14} /> : <CopyIcon size={14} />}
          </button>
          <a className="t-tiny px-2 underline-offset-2 hover:underline" href={explorerToken(BRAND.ca)} target="_blank" rel="noreferrer">
            Explorer
          </a>
        </>
      ) : null}
    </div>
  );
}
