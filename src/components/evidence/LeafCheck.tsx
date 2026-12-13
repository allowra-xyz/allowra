"use client";

import { useState } from "react";
import { recount, type RecountResult } from "@/lib/recount";

/* Check any leaf of a day in the browser: header hash, Merkle path, live or historical reads, storage proof when present. */
export function LeafCheck({ day, leafCount, proven }: { day: number; leafCount: number; proven: number[] }) {
  const [i, setI] = useState(String(proven[0] ?? 0));
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<RecountResult | null>(null);
  const [err, setErr] = useState("");
  async function go(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr("");
    setRes(null);
    try {
      const j = await fetch(`/api/leaf?day=${day}&i=${Number(i)}`).then((r) => r.json());
      if (j.error) throw new Error(j.error);
      const r = await recount({ day: j.day, version: j.version, root: j.root, block: j.block, stateRoot: j.stateRoot, blockHash: j.blockHash, leaves: [j.leaf] }, () => {});
      setRes(r);
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : "The check could not run.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div data-testid="leaf-check">
      <form onSubmit={go} className="flex flex-col gap-2 sm:flex-row sm:items-end">
        <label className="grid gap-1">
          <span className="t-tiny text-[var(--color-mute)]">Leaf index (0 to {(leafCount - 1).toLocaleString("en-US")})</span>
          <input className="field sm:w-[200px]" inputMode="numeric" value={i} onChange={(e) => setI(e.target.value.replace(/\D/g, ""))} data-testid="leaf-index" />
        </label>
        <button type="submit" className="btn btn-dark min-h-[44px]" disabled={busy} data-testid="leaf-run">
          {busy ? "Checking…" : "Check this leaf"}
        </button>
      </form>
      {proven.length ? (
        <p className="mt-3 text-[13px] text-[var(--color-mute)]">
          Leaves with a storage proof in this day file: {proven.slice(0, 24).join(", ")}
          {proven.length > 24 ? "…" : ""}
        </p>
      ) : null}
      {err ? <p className="mt-3 text-[13px] text-[var(--color-bad)]">{err}</p> : null}
      {res ? (
        <ul className="mt-5 grid gap-2" data-testid="leaf-steps">
          {res.steps.map((s) => (
            <li key={s.id} className="stepline">
              <span>
                <span className="block font-semibold text-[var(--color-ink)]">{s.label}</span>
                <span className="block">{s.value}</span>
              </span>
              <span className={s.state === "pass" ? "chip chip-neon" : s.state === "fail" ? "chip chip-bad" : "chip"}>{s.state === "pass" ? "pass" : s.state === "fail" ? "differs" : "note"}</span>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
