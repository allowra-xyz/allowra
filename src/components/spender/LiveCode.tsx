"use client";

import { useEffect, useState } from "react";
import { explorerAddress, shortAddress } from "@/config/brand";
import { ADMIN_SLOT, BEACON_SLOT, IMPL_SLOT } from "@/config/chainfacts";
import { rpcBatchLoose } from "@/lib/client";
import type { SpenderFacts } from "@/lib/day";

const addrOf = (w: unknown) => (typeof w === "string" && /^0x[0-9a-fA-F]{64}$/.test(w) && BigInt(w) !== 0n ? ("0x" + w.slice(-40)).toLowerCase() : null);

/*
 * Upgradeability read live in the browser: the three ERC-1967 slots of the spender and whether the admin (if any) has code,
 * shown next to the values the keeper read at the snapshot block. A change since the snapshot is called out.
 */
export function LiveCode({ spender, snap }: { spender: string; snap: SpenderFacts | null }) {
  const [live, setLive] = useState<{ code: number | null; impl: string | null; admin: string | null; beacon: string | null; adminCode: boolean | null; block: number | null } | null>(null);
  const [err, setErr] = useState(false);
  useEffect(() => {
    let on = true;
    (async () => {
      try {
        const r = await rpcBatchLoose([
          { method: "eth_getCode", params: [spender, "latest"] },
          { method: "eth_getStorageAt", params: [spender, IMPL_SLOT, "latest"] },
          { method: "eth_getStorageAt", params: [spender, ADMIN_SLOT, "latest"] },
          { method: "eth_getStorageAt", params: [spender, BEACON_SLOT, "latest"] },
          { method: "eth_blockNumber", params: [] },
        ]);
        const admin = addrOf(r[2]);
        let adminCode: boolean | null = null;
        if (admin) {
          const c = await rpcBatchLoose([{ method: "eth_getCode", params: [admin, "latest"] }]);
          adminCode = typeof c[0] === "string" ? c[0].length > 2 : null;
        }
        if (on) setLive({ code: typeof r[0] === "string" ? (r[0].length - 2) / 2 : null, impl: addrOf(r[1]), admin, beacon: addrOf(r[3]), adminCode, block: typeof r[4] === "string" ? Number(BigInt(r[4])) : null });
      } catch {
        if (on) setErr(true);
      }
    })();
    return () => {
      on = false;
    };
  }, [spender]);
  const row = (k: string, s: string | null | undefined, l: string | null | undefined, note?: string) => {
    const changed = live && snap && (s ?? null) !== (l ?? null);
    return (
      <tr key={k}>
        <td className="t-tiny text-[var(--color-mute)]">{k}</td>
        <td className="mono text-[12.5px]">{s === undefined ? "not read" : s ? <a className="tlink" href={explorerAddress(s)} target="_blank" rel="noreferrer">{shortAddress(s)}</a> : "none"}</td>
        <td className="mono text-[12.5px]">
          {live ? l ? <a className="tlink" href={explorerAddress(l)} target="_blank" rel="noreferrer">{shortAddress(l)}</a> : "none" : err ? "not readable" : "reading…"}
          {changed ? <span className="chip chip-bad ml-2">changed</span> : null}
          {note ? <span className="ml-2 text-[var(--color-mute)]">{note}</span> : null}
        </td>
      </tr>
    );
  };
  return (
    <div data-testid="live-code">
      <table className="tbl">
        <thead>
          <tr>
            <th>Fact</th>
            <th>At the snapshot</th>
            <th>Now{live?.block ? ` (block ${live.block.toLocaleString("en-US")})` : ""}</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td className="t-tiny text-[var(--color-mute)]">Code size</td>
            <td className="mono text-[12.5px]">{snap?.codeSize === undefined || snap?.codeSize === null ? "not read" : `${snap.codeSize.toLocaleString("en-US")} bytes`}</td>
            <td className="mono text-[12.5px]">{live?.code === null || live?.code === undefined ? (err ? "not readable" : "reading…") : `${live.code.toLocaleString("en-US")} bytes`}</td>
          </tr>
          {row("Implementation", snap ? snap.implementation : undefined, live?.impl)}
          {row("Admin", snap ? snap.admin : undefined, live?.admin, live?.admin ? (live.adminCode ? "a contract" : live.adminCode === false ? "a wallet (no code)" : "") : undefined)}
          {row("Beacon", snap ? snap.beacon : undefined, live?.beacon)}
        </tbody>
      </table>
      <p className="mt-3 text-[13px] text-[var(--color-mute)]">
        ERC-1967 slots only. A contract can be changeable in other ways (its own owner functions, a custom proxy layout); empty slots do not prove it is fixed.
      </p>
    </div>
  );
}
