"use client";

import { useState } from "react";
import { encodeAbiParameters } from "viem";
import { explorerAddress, isAddress } from "@/config/brand";
import { PARAMS } from "@/config/contracts";
import { useWallet } from "@/components/wallet/WalletProvider";
import { useWalletModal } from "@/components/wallet/WalletButton";
import { explain, waitForReceipt } from "@/lib/client";
import { CREATION } from "@/lib/abi";

const LAYOUT = { type: "tuple", components: [{ name: "balanceBase", type: "bytes32" }, { name: "allowanceBase", type: "bytes32" }] } as const;

export function constructorArgs(publisher: `0x${string}`) {
  const L = PARAMS.layouts;
  return encodeAbiParameters(
    [{ type: "address" }, { type: "address" }, { type: "address" }, { type: "address" }, { type: "address" }, { type: "bytes32" }, LAYOUT, LAYOUT, LAYOUT, { type: "bytes32" }],
    [
      publisher,
      PARAMS.permit2 as `0x${string}`,
      PARAMS.weth as `0x${string}`,
      PARAMS.usdg as `0x${string}`,
      PARAMS.stockFactory as `0x${string}`,
      PARAMS.stockProxyCodehash as `0x${string}`,
      L.stock as { balanceBase: `0x${string}`; allowanceBase: `0x${string}` },
      L.weth as { balanceBase: `0x${string}`; allowanceBase: `0x${string}` },
      L.usdg as { balanceBase: `0x${string}`; allowanceBase: `0x${string}` },
      L.permit2AllowanceBase as `0x${string}`,
    ],
  );
}

export function DeployPanel() {
  const w = useWallet();
  const modal = useWalletModal();
  const [publisher, setPublisher] = useState("");
  const [msg, setMsg] = useState("");
  const [addr, setAddr] = useState<string | null>(null);
  async function deploy() {
    if (!w.address) return modal.open();
    if (!isAddress(publisher)) return setMsg("Enter the keeper's publisher address first (0x + 40 hex).");
    try {
      const data = CREATION.AllowraLedger + constructorArgs(publisher as `0x${string}`).slice(2);
      setMsg("Estimating gas…");
      const hash = await w.sendTransaction({ data });
      setMsg(`Sent ${hash}. Waiting for the block…`);
      const r = await waitForReceipt(hash, 300_000);
      setAddr(r.contractAddress);
      setMsg(r.ok ? `Deployed in block ${r.blockNumber}, tx ${hash}` : `Failed on chain, tx ${hash}`);
    } catch (e) {
      setMsg(explain(e));
    }
  }
  return (
    <div className="mt-8 grid gap-3">
      <label className="t-tiny text-white/70" htmlFor="publisher">
        Publisher (keeper address)
      </label>
      <input id="publisher" className="field max-w-[520px]" value={publisher} onChange={(e) => setPublisher(e.target.value.trim())} placeholder="0x…" spellCheck={false} data-testid="publisher-input" />
      <button type="button" className="btn btn-neon justify-self-start" onClick={deploy} data-testid="deploy-btn">
        {w.address ? "Deploy AllowraLedger" : "Connect a wallet"}
      </button>
      {msg ? (
        <p className="text-[14px] text-white/80" data-testid="deploy-status">
          {msg}
        </p>
      ) : null}
      {addr ? (
        <a className="tlink mono text-[var(--color-neon)]" href={explorerAddress(addr)} target="_blank" rel="noreferrer" data-testid="deploy-address">
          {addr}
        </a>
      ) : null}
    </div>
  );
}
