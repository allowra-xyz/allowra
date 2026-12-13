"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { explorerAddress, shortAddress } from "@/config/brand";
import { pickRandom, recount, type PairResult, type RecountInput, type Step } from "@/lib/recount";
import { units, usdShort, count } from "@/lib/format";

export type PanelSpender = { spender: string; name: string | null; usdE8: string; wallets: number; pairs: number };

type Tab = "graph" | "log" | "pairs";

const STATE_CHIP: Record<Step["state"], string> = { pending: "chip", pass: "chip chip-neon", fail: "chip chip-bad", info: "chip" };
const STATE_WORD: Record<Step["state"], string> = { pending: "waiting", pass: "pass", fail: "differs", info: "note" };

/*
 * The product panel of the home page (reference: a large app window with a conversation on the left and an entity graph on
 * the right). Here it is the working recount: pick a spender, press Recount, and the browser checks 20 random leaves of the
 * latest day against the chain (lib/recount.ts). The graph lights each spender -> token -> wallet edge as its pair is read.
 */
export function RecountPanel({ spenders, block }: { spenders: PanelSpender[]; block: number | null }) {
  const [sel, setSel] = useState(0);
  const [tab, setTab] = useState<Tab>("graph");
  const [steps, setSteps] = useState<Step[]>([]);
  const [pairs, setPairs] = useState<PairResult[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [meta, setMeta] = useState<{ count: number; day: number; mode: string } | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  const spender = spenders[sel];

  const run = useCallback(async () => {
    if (!spender || busy) return;
    setBusy(true);
    setErr("");
    setSteps([]);
    setPairs([]);
    try {
      const h = await fetch(`/api/recount?spender=${spender.spender}`).then((r) => r.json());
      if (!h.ready) throw new Error(h.reason ?? "No day is loaded on this server.");
      setMeta({ count: h.count, day: h.day, mode: h.mode });
      const pick = pickRandom(h.count, 20);
      const body = await fetch(`/api/recount?spender=${spender.spender}&pick=${pick.join(",")}`).then((r) => r.json());
      const input: RecountInput = { day: body.day, version: body.version, root: body.root, block: body.block, stateRoot: body.stateRoot, blockHash: body.blockHash, leaves: body.leaves };
      setPairs(input.leaves.map((leaf) => ({ index: leaf.index, leaf, inRoot: false, readAt: "none", allowanceNow: null, balanceNow: null, expirationNow: null, same: null, stateProof: "absent" })));
      await recount(input, (s, p) => {
        setSteps(s);
        setPairs(p);
      });
    } catch (e) {
      setErr(e instanceof Error ? e.message : "The recount could not run.");
    } finally {
      setBusy(false);
    }
  }, [spender, busy]);

  // The hero button asks for a recount of the top spender.
  useEffect(() => {
    const on = () => {
      setSel(0);
      setTimeout(() => ref.current?.querySelector<HTMLButtonElement>("[data-recount-run]")?.click(), 50);
    };
    window.addEventListener("allowra:recount", on);
    return () => window.removeEventListener("allowra:recount", on);
  }, []);

  const done = steps.length > 0 && steps.every((s) => s.state !== "pending");

  return (
    <div className="panel" ref={ref} data-testid="recount-panel">
      <div className="panel-bar">
        <span className="inline-flex items-center gap-2">
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true">
            <path d="M2 5V2.5h2.5M11.5 2.5H14V5M14 11v2.5h-2.5M4.5 13.5H2V11" />
            <circle cx="8" cy="8" r="2.4" />
          </svg>
          Spender recount
        </span>
        <span className="flex items-center gap-1" role="tablist" aria-label="Recount views">
          {(["graph", "log", "pairs"] as Tab[]).map((t) => (
            <button key={t} type="button" role="tab" aria-selected={tab === t} className="panel-tab" onClick={() => setTab(t)} data-testid={`tab-${t}`}>
              {t === "graph" ? "Graph" : t === "log" ? "Check log" : "Pairs"}
            </button>
          ))}
        </span>
      </div>
      <div className="grid lg:grid-cols-[minmax(0,0.82fr)_minmax(0,1.18fr)]">
        <div className="grid content-start gap-3 border-b border-[var(--color-rule2)] p-4 lg:border-b-0 lg:border-r">
          <label className="t-tiny text-[var(--color-mute)]" htmlFor="recount-spender">
            Spender
          </label>
          <select id="recount-spender" className="field !h-10 text-[13px]" value={sel} onChange={(e) => setSel(Number(e.target.value))} disabled={busy || spenders.length === 0} data-testid="recount-select">
            {spenders.map((s, i) => (
              <option key={s.spender} value={i}>
                #{i + 1} {s.name ? `${s.name} · ` : ""}
                {shortAddress(s.spender)} · {usdShort(s.usdE8)}
              </option>
            ))}
          </select>
          <div className="bubble">
            {spender ? (
              <>
                Recount <span className="mono">{shortAddress(spender.spender)}</span>: pick {spender.pairs > 20 ? `20 of its ${count(spender.pairs, "open pair")}` : `all ${count(spender.pairs, "open pair")}`} at random in this browser, hash them up to the day&apos;s root and read each one
                from the token contracts{block ? ` at block ${block.toLocaleString("en-US")}` : ""}.
              </>
            ) : (
              "No day has been counted on this server yet, so there is nothing to recount."
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" className="btn btn-dark" onClick={run} disabled={busy || !spender} data-recount-run data-testid="recount-run">
              {busy ? "Recounting…" : done ? "Recount 20 more" : "Recount"}
            </button>
            {spender ? (
              <Link href={`/spender/${spender.spender}`} className="lnk text-[12px]">
                Spender page <span className="ar">→</span>
              </Link>
            ) : null}
          </div>
          {err ? <p className="text-[13px] text-[var(--color-bad)]">{err}</p> : null}
          <ul className="grid gap-2" aria-live="polite" data-testid="recount-steps">
            {steps.map((s) => (
              <li key={s.id} className="stepline">
                <span className="min-w-0">
                  <span className="block font-semibold text-[var(--color-ink)]">{s.label}</span>
                  {s.value ? <span className="block break-words">{s.value}</span> : null}
                </span>
                <span className={STATE_CHIP[s.state]}>{STATE_WORD[s.state]}</span>
              </li>
            ))}
          </ul>
          {done ? (
            <p className="text-[12.5px] leading-snug text-[var(--color-mute)]">
              A pass means the counted values are the chain&apos;s values. It is not a safety verdict on the spender. {meta?.mode === "dry-run" ? "This day is the keeper's dry run, not yet published on chain." : null}
            </p>
          ) : null}
        </div>
        <div className="min-h-[420px]">
          {tab === "graph" ? <Graph pairs={pairs} spender={spender?.spender ?? null} /> : null}
          {tab === "log" ? <Log steps={steps} /> : null}
          {tab === "pairs" ? <Pairs pairs={pairs} /> : null}
        </div>
      </div>
    </div>
  );
}

function Log({ steps }: { steps: Step[] }) {
  if (!steps.length) return <p className="p-5 text-[14px] text-[var(--color-mute)]">Press Recount to see each check with its numbers.</p>;
  return (
    <ol className="grid gap-0 p-2 text-[13.5px]">
      {steps.map((s, i) => (
        <li key={s.id} className="grid grid-cols-[28px_minmax(0,1fr)_auto] items-start gap-2 border-b border-[var(--color-rule2)] px-3 py-3">
          <span className="mono text-[var(--color-mute)]">{String(i + 1).padStart(2, "0")}</span>
          <span>
            <span className="font-semibold">{s.label}</span>
            <span className="mt-1 block break-words text-[var(--color-mute)]">{s.value || "…"}</span>
          </span>
          <span className={STATE_CHIP[s.state]}>{STATE_WORD[s.state]}</span>
        </li>
      ))}
    </ol>
  );
}

function Pairs({ pairs }: { pairs: PairResult[] }) {
  if (!pairs.length) return <p className="p-5 text-[14px] text-[var(--color-mute)]">The 20 pairs appear here once picked.</p>;
  return (
    <div className="max-h-[520px] overflow-auto">
      <table className="tbl text-[12.5px]">
        <thead>
          <tr>
            <th>Token</th>
            <th>Wallet</th>
            <th className="r">Allowance</th>
            <th className="r">Balance</th>
            <th>Root</th>
            <th>Chain</th>
          </tr>
        </thead>
        <tbody>
          {pairs.map((p) => (
            <tr key={p.index}>
              <td className="whitespace-nowrap">
                {p.leaf.token.symbol}
                {p.leaf.via === 1 ? <span className="chip ml-1">P2</span> : null}
              </td>
              <td className="mono">
                <a className="tlink" href={explorerAddress(p.leaf.owner)} target="_blank" rel="noreferrer">
                  {shortAddress(p.leaf.owner, 5, 3)}
                </a>
              </td>
              <td className="r mono">{units(p.leaf.allowance, p.leaf.token.decimals, 2)}</td>
              <td className="r mono">{units(p.leaf.balance, p.leaf.token.decimals, 2)}</td>
              <td>{p.inRoot ? <span className="chip chip-neon">in</span> : <span className="chip">…</span>}</td>
              <td>{p.same === null ? <span className="chip">…</span> : p.same ? <span className="chip chip-neon">same</span> : <span className="chip chip-bad">moved</span>}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/* Spender -> tokens -> wallets, laid out in three columns; edges light up as pairs are read. */
function Graph({ pairs, spender }: { pairs: PairResult[]; spender: string | null }) {
  const W = 640;
  const H = 440;
  const layout = useMemo(() => {
    const tokens = [...new Map(pairs.map((p) => [p.leaf.token.address, p.leaf.token.symbol])).entries()];
    const ty = (i: number) => (H / (tokens.length + 1)) * (i + 1);
    const wy = (i: number) => (H / (pairs.length + 1)) * (i + 1);
    return { tokens, ty, wy };
  }, [pairs]);
  if (!pairs.length)
    return (
      <div className="graph-stage relative grid h-full min-h-[420px] place-items-center p-6 text-center text-[14px] text-[var(--color-mute)]">
        <div>
          <svg width="64" height="64" viewBox="0 0 64 64" aria-hidden="true" className="mx-auto mb-3 opacity-70">
            <circle cx="12" cy="32" r="7" fill="#000" />
            {[14, 32, 50].map((y) => (
              <g key={y}>
                <line x1="12" y1="32" x2="34" y2={y} stroke="#000" strokeWidth="1" />
                <circle cx="34" cy={y} r="4" fill="#fff" stroke="#000" />
                <line x1="34" y1={y} x2="54" y2={y - 5} stroke="#000" strokeWidth="1" opacity=".5" />
                <line x1="34" y1={y} x2="54" y2={y + 5} stroke="#000" strokeWidth="1" opacity=".5" />
              </g>
            ))}
          </svg>
          The graph draws the spender, its tokens and 20 wallets once you press Recount.
        </div>
      </div>
    );
  const sx = 70;
  const tx = 300;
  const wx = 560;
  return (
    <div className="graph-stage h-full">
      <svg viewBox={`0 0 ${W} ${H}`} className="block h-auto w-full" role="img" aria-label="Spender, tokens and wallets of the recounted pairs" data-testid="recount-graph">
        {layout.tokens.map(([addr], i) => (
          <line key={addr} x1={sx} y1={H / 2} x2={tx} y2={layout.ty(i)} stroke="#121211" strokeWidth="1.2" />
        ))}
        {pairs.map((p, i) => {
          const ti = layout.tokens.findIndex(([a]) => a === p.leaf.token.address);
          const col = p.same === null ? "#b9b6b0" : p.same ? "#121211" : "#c2361f";
          return <path key={p.index} d={`M${tx},${layout.ty(ti)} C${(tx + wx) / 2},${layout.ty(ti)} ${(tx + wx) / 2},${layout.wy(i)} ${wx},${layout.wy(i)}`} fill="none" stroke={col} strokeWidth={p.same === null ? 0.8 : 1.1} style={{ transition: "stroke .3s" }} />;
        })}
        <g>
          <circle cx={sx} cy={H / 2} r="22" fill="#000" />
          <circle cx={sx} cy={H / 2} r="7" fill="#ccff00" />
          <text x={sx} y={H / 2 + 40} textAnchor="middle" fontSize="11" fontFamily="var(--font-mono)" fill="#121211">
            {spender ? shortAddress(spender, 6, 4) : ""}
          </text>
        </g>
        {layout.tokens.map(([addr, sym], i) => (
          <g key={addr}>
            <rect x={tx - 34} y={layout.ty(i) - 12} width="68" height="24" rx="4" fill="#fff" stroke="#121211" />
            <text x={tx} y={layout.ty(i) + 4} textAnchor="middle" fontSize="11" fontWeight="600" fill="#121211">
              {sym.length > 8 ? sym.slice(0, 8) : sym}
            </text>
          </g>
        ))}
        {pairs.map((p, i) => {
          const fill = p.same === null ? "#fff" : p.same ? "#ccff00" : "#fbe2dc";
          return (
            <g key={p.index}>
              <circle cx={wx} cy={layout.wy(i)} r="6" fill={fill} stroke="#121211" style={{ transition: "fill .3s" }} />
              <text x={wx + 12} y={layout.wy(i) + 3.5} fontSize="9.5" fontFamily="var(--font-mono)" fill="#5f5d59">
                {shortAddress(p.leaf.owner, 4, 3)}
              </text>
            </g>
          );
        })}
      </svg>
      <div className="flex flex-wrap gap-3 px-4 pb-3 text-[11.5px] text-[var(--color-mute)]">
        <span className="inline-flex items-center gap-1.5">
          <i className="inline-block h-2.5 w-2.5 rounded-full border border-black bg-[var(--color-neon)]" /> equals the leaf
        </span>
        <span className="inline-flex items-center gap-1.5">
          <i className="inline-block h-2.5 w-2.5 rounded-full border border-black bg-[#fbe2dc]" /> moved since the snapshot
        </span>
        <span className="inline-flex items-center gap-1.5">
          <i className="inline-block h-2.5 w-2.5 rounded-full border border-black bg-white" /> not read yet
        </span>
      </div>
    </div>
  );
}
