"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { useWallet } from "@/components/wallet/WalletProvider";

/* Address field used on the home page and /address. "Use my wallet" fills the connected address; nothing is signed. */
export function AddressForm({ tone = "light", initial = "" }: { tone?: "light" | "dark"; initial?: string }) {
  const router = useRouter();
  const w = useWallet();
  const [v, setV] = useState(initial);
  const [bad, setBad] = useState(false);
  const go = (a: string) => {
    if (!/^0x[0-9a-fA-F]{40}$/.test(a.trim())) return setBad(true);
    setBad(false);
    router.push(`/address/${a.trim().toLowerCase()}`);
  };
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        go(v);
      }}
      className="grid gap-2"
      data-testid="address-form"
    >
      <label htmlFor="addr-in" className={`t-tiny ${tone === "dark" ? "text-white/70" : "text-[var(--color-mute)]"}`}>
        Wallet address
      </label>
      <div className="flex flex-col gap-2 sm:flex-row">
        <input id="addr-in" className="field" placeholder="0x…" value={v} onChange={(e) => setV(e.target.value)} spellCheck={false} autoComplete="off" data-testid="address-input" />
        <button type="submit" className={`btn ${tone === "dark" ? "btn-white" : "btn-dark"} min-h-[44px]`}>
          Check
        </button>
      </div>
      <div className="flex flex-wrap items-center gap-3 text-[13px]">
        {w.address ? (
          <button type="button" className="tlink" onClick={() => go(w.address!)} data-testid="use-wallet">
            Use my connected wallet
          </button>
        ) : null}
        {bad ? <span className="text-[var(--color-bad)]">Enter a 0x address of 40 hex characters.</span> : <span className={tone === "dark" ? "text-white/60" : "text-[var(--color-mute)]"}>Read only. No signature, no transaction.</span>}
      </div>
    </form>
  );
}
