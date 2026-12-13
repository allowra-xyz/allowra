"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { shortAddress } from "@/config/brand";
import { PERMIT2 } from "@/config/chainfacts";
import { rpcBatchLoose } from "@/lib/client";
import { units, usdShort } from "@/lib/format";
import { decodeAbiParameters } from "viem";

type Row = {
  token: { address: string; symbol: string; decimals: number; kind: string; priceE8: string | null; multiplier: string | null };
  spender: string;
  via: number;
  allowance: string;
  expiration: string;
  balance: string;
  effective: string;
  usdE8: string;
  index: number;
};
type Live = { allowance: bigint | null; balance: bigint | null; expiration: bigint | null };

const word = (a: string) => a.slice(2).toLowerCase().padStart(64, "0");

/* One wallet's open approvals from the latest day, each read again live from the token contract (and Permit2). */
export function AddressView({ address }: { address: string }) {
  const [data, setData] = useState<{ ready: boolean; day?: number; block?: number; rows?: Row[] } | null>(null);
  const [live, setLive] = useState<Record<number, Live>>({});
  const [err, setErr] = useState("");
  useEffect(() => {
    let on = true;
    (async () => {
      try {
        const j = await fetch(`/api/address/${address}`).then((r) => r.json());
        if (!on) return;
        setData(j);
        const rows: Row[] = j.rows ?? [];
        const calls = rows.flatMap((r) => [
          { method: "eth_call", params: [{ to: r.token.address, data: "0x70a08231" + word(address) }, "latest"] },
          r.via === 0
            ? { method: "eth_call", params: [{ to: r.token.address, data: "0xdd62ed3e" + word(address) + word(r.spender) }, "latest"] }
            : { method: "eth_call", params: [{ to: PERMIT2, data: "0x927da105" + word(address) + word(r.token.address) + word(r.spender) }, "latest"] },
        ]);
        const out: (unknown | null)[] = [];
        for (let i = 0; i < calls.length && i < 400; i += 20) out.push(...(await rpcBatchLoose(calls.slice(i, i + 20))));
        const m: Record<number, Live> = {};
        rows.forEach((r, i) => {
          const b = out[i * 2];
          const a = out[i * 2 + 1];
          const big = (x: unknown) => (typeof x === "string" && x.length >= 66 ? BigInt(x.slice(0, 66)) : null);
          if (r.via === 0) m[r.index] = { balance: big(b), allowance: big(a), expiration: null };
          else {
            let amt: bigint | null = null;
            let exp: bigint | null = null;
            if (typeof a === "string" && a.length >= 194) {
              const [x, y] = decodeAbiParameters([{ type: "uint160" }, { type: "uint48" }, { type: "uint48" }], a as `0x${string}`);
              amt = x;
              exp = BigInt(y);
            }
            m[r.index] = { balance: big(b), allowance: amt, expiration: exp };
          }
        });
        if (on) setLive(m);
      } catch {
        if (on) setErr("The approvals could not be loaded.");
      }
    })();
    return () => {
      on = false;
    };
  }, [address]);
  if (err) return <p className="text-[var(--color-bad)]">{err}</p>;
  if (!data) return <p className="text-[var(--color-mute)]">Loading…</p>;
  if (!data.ready) return <p className="text-[var(--color-mute)]">No day has been counted on this server yet.</p>;
  const rows = data.rows ?? [];
  if (!rows.length)
    return (
      <p className="max-w-[60ch] text-[15px] text-[var(--color-ink2)]" data-testid="address-empty">
        No open approval of a tracked token from this address in the day file of block {data.block?.toLocaleString("en-US")}. Approvals of other tokens, and approvals given after that block, are not in this
        list.
      </p>
    );
  const total = rows.reduce((n, r) => n + BigInt(r.usdE8), 0n);
  return (
    <div>
      <p className="t-h4" data-testid="address-total">
        {rows.length} open approvals, {usdShort(total)} reachable at block {data.block?.toLocaleString("en-US")}.
      </p>
      <table className="tbl mt-6" data-testid="address-table">
        <thead>
          <tr>
            <th>Spender</th>
            <th>Token</th>
            <th className="r hidden sm:table-cell">Allowance</th>
            <th className="r">Dollars</th>
            <th>Now</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const l = live[r.index];
            const same = l && l.allowance !== null && l.balance !== null ? l.allowance === BigInt(r.allowance) && l.balance === BigInt(r.balance) : null;
            const closed = l && l.allowance === 0n;
            return (
              <tr key={r.index}>
                <td className="mono text-[12.5px]">
                  <Link className="tlink" href={`/spender/${r.spender}`}>
                    {shortAddress(r.spender)}
                  </Link>
                </td>
                <td>
                  {r.token.symbol}
                  {r.via === 1 ? <span className="chip ml-1">Permit2</span> : null}
                </td>
                <td className="r mono hidden text-[12.5px] sm:table-cell">{units(r.allowance, r.token.decimals, 2)}</td>
                <td className="r num">{usdShort(r.usdE8)}</td>
                <td>{!l ? <span className="chip">reading</span> : closed ? <span className="chip chip-neon">closed since</span> : same ? <span className="chip">unchanged</span> : <span className="chip chip-bad">changed</span>}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="note mt-8 max-w-[760px]">
        To close an approval, set it to zero from the wallet that gave it (in your wallet app or the spender&apos;s own site). Checking needs no signature, and ALLOWRA cannot revoke for you.
      </p>
    </div>
  );
}
