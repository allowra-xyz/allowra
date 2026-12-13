"use client";

import { useState } from "react";
import { encodeFunctionData } from "viem";
import { CONTRACTS, ledgerLive } from "@/config/contracts";
import { explorerTx } from "@/config/brand";
import { LEDGER_ABI } from "@/lib/abi";
import { explain, precheck, waitForReceipt } from "@/lib/client";
import { useWallet } from "@/components/wallet/WalletProvider";
import { useWalletModal } from "@/components/wallet/WalletButton";

/*
 * Permissionless calls anyone can send from their own wallet: draw a day's random check. (Proving those leaves and recording faults need
 * proofs from an archive node; the keeper and scripts/challenge.mjs do that.) Disabled until the contract is deployed.
 */
export function LedgerActions({ day }: { day: number | null }) {
  const w = useWallet();
  const modal = useWalletModal();
  const [msg, setMsg] = useState("");
  const [tx, setTx] = useState("");
  const live = ledgerLive();
  async function draw() {
    if (!live || day === null) return;
    if (!w.address) return modal.open();
    try {
      const data = encodeFunctionData({ abi: LEDGER_ABI, functionName: "drawSample", args: [day] });
      setMsg("Checking…");
      await precheck(w.address, CONTRACTS.ledger, data);
      const hash = await w.sendTransaction({ to: CONTRACTS.ledger, data });
      setTx(hash);
      setMsg("Sent. Waiting for the block…");
      const r = await waitForReceipt(hash, 120_000);
      setMsg(r.ok ? `Done in block ${r.blockNumber.toLocaleString("en-US")}.` : "Failed on chain.");
    } catch (e) {
      setMsg(explain(e));
    }
  }
  return (
    <div className="grid gap-3" data-testid="ledger-actions">
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" className="btn btn-dark" onClick={draw} disabled={!live || day === null} data-testid="draw-sample">
          Draw the random check{day !== null ? ` for day ${day}` : ""}
        </button>
        {!live ? <span className="text-[13px] text-[var(--color-mute)]">Available once AllowraLedger is deployed.</span> : null}
      </div>
      {msg ? <p className="text-[13px] text-[var(--color-ink2)]">{msg}</p> : null}
      {tx ? (
        <a className="tlink mono text-[12.5px]" href={explorerTx(tx)} target="_blank" rel="noreferrer">
          {tx}
        </a>
      ) : null}
    </div>
  );
}
