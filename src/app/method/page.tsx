import { PageHead } from "@/components/page/PageHead";
import { PARAMS } from "@/config/contracts";
import { LIMITS, pageMeta } from "@/lib/seo";

export const metadata = pageMeta({ path: "/method", title: "Method | ALLOWRA", description: "How ALLOWRA finds approvals, decides which are open, prices what could be pulled, builds the daily Merkle root and how anyone can prove it wrong." });

const STEPS: [string, string, string][] = [
  ["01", "Tracked tokens", `Every token deployed by Robinhood's stock-token factory (${PARAMS.stockFactory}) whose runtime code hash is the stock-token proxy (${PARAMS.stockProxyCodehash.slice(0, 10)}…), plus USDG and WETH. The contract checks the same rule, so a token outside it cannot be counted.`],
  ["02", "Candidate pairs", "Every (token, owner, spender) seen in an Approval event of a tracked token, and every (token, owner, spender) seen in a Permit2 Approval or Permit event for a tracked token. Events are read from the chain's own logs; a pair seen once stays a candidate."],
  ["03", "Open at one block", "Each day the keeper picks one block and reads every candidate at that block through Multicall3. An ERC-20 approval is open when the allowance is above zero. A Permit2 allowance is open when its amount is above zero and it has not expired at that block's time."],
  ["04", "Pullable now", "For each open pair, the smaller of the allowance and the owner's balance. For Permit2, the smaller of the Permit2 amount, the owner's ERC-20 approval to Permit2 and the balance. That is what the spender could move at that block if its code or keys allowed it."],
  ["05", "Dollars", "Chainlink feeds on Robinhood Chain, read at the same block: the stock token's own feed (in shares, using the token's share multiplier), USDG / USD and ETH / USD. The feed's age is shown. A token without a feed is counted in pairs and wallets but adds $0, and is listed."],
  ["06", "Leaves and root", "Each open pair becomes a leaf: day, version, token, owner, spender, via, allowance, expiration and balance, hashed twice. Leaves are sorted by the hash of (token, owner, spender, via) and form a Merkle tree. The root, the block's header and the day file's sha256 go to AllowraLedger."],
  ["07", "Anchored state", "The contract stores the hash of the snapshot block read from the chain's ArbSys precompile (nobody chooses it) and keeps the state root from the header that hashes to it. Every proof is checked against that state root."],
  ["08", "Random check and faults", `After each publication, ${PARAMS.sampleSize} leaves are picked from the hash of the next block, and anyone can prove them. Anyone can also record a fault: a wrong value, a pair that was not open, an open pair left out (proven between its two neighbours), keys out of order, or a token outside the set. A faulted day may be published again, at most ${PARAMS.maxVersions} times.`],
];

const HOSTILE: [string, string][] = [
  ["Partial inputs", "An omission is only accepted between two adjacent leaves, so a caller cannot pick a convenient subset; the full key order is enforced by its own fault."],
  ["Stale proofs", "Every proof is checked against the state root of that day's snapshot block, so a proof from another block, day or version fails the hash walk."],
  ["Starved sub-calls", "Token reads inside a fault check need a fixed gas reserve first. With less gas the call reverts with NotEnoughGas instead of reading a failed call as \"absent\"."],
  ["Minor records blocking a real one", "Each fault is recorded under its own id (kind, day, version, leaf). A small fault never closes the day to a larger one, and the random-check window is decided by block numbers alone."],
];

export default function MethodPage() {
  return (
    <>
      <PageHead label="Method" title="How a dollar figure is counted.">
        Eight steps from an Approval event to a root on chain. Every step names the address or rule it uses, so it can be repeated by anyone with an RPC.
      </PageHead>
      <section className="sec sec-white on-light">
        <div className="wrap grid gap-10 md:grid-cols-2 xl:grid-cols-4">
          {STEPS.map(([n, h, p]) => (
            <div key={n} className="col-rule" data-reveal>
              <p className="t-label text-[var(--color-mute)]">{n}</p>
              <h2 className="t-h4 mt-5">{h}</h2>
              <p className="mt-3 text-[14.5px] leading-snug text-[var(--color-ink2)] [overflow-wrap:anywhere]">{p}</p>
            </div>
          ))}
        </div>
      </section>
      <section className="sec sec-stone on-light">
        <div className="wrap">
          <p className="t-label text-[var(--color-mute)]">Permissionless calls</p>
          <h2 className="t-display mt-3 max-w-[18ch]">Open to everyone, without griefing.</h2>
          <div className="mt-10 grid gap-3 md:grid-cols-2">
            {HOSTILE.map(([h, p]) => (
              <div key={h} className="mcard min-h-0 bg-white" data-reveal>
                <span className="t-h4">{h}</span>
                <span className="text-[14.5px] leading-snug text-[var(--color-ink2)]">{p}</span>
              </div>
            ))}
          </div>
          <p className="mt-6 text-[13px] text-[var(--color-mute)]">Each case has a hostile test in the contract test suite.</p>
        </div>
      </section>
      <section className="sec sec-white on-light">
        <div className="wrap grid gap-10 lg:grid-cols-2">
          <div>
            <h2 className="t-h3">What the count does not say</h2>
            <ul className="mt-6 grid gap-3 text-[15px] leading-snug text-[var(--color-ink2)]">
              <li className="col-rule">Approvals of tokens outside the tracked set (other ERC-20s, NFTs) are not counted.</li>
              <li className="col-rule">An approval given after the snapshot block appears the next day.</li>
              <li className="col-rule">The candidate list is only as complete as the event history the keeper has read; the day file states how much it covered. An open pair it missed can be recorded as a fault.</li>
              <li className="col-rule">Upgradeability is read from the three ERC-1967 slots only. Other ways a contract can change are not detected.</li>
              <li className="col-rule">The official RPC serves storage proofs only for blocks from the last few seconds (head minus 100 worked, head minus 300 did not, 14 Dec 2026), while reading a full day takes about a minute. Day files therefore carry storage proofs only when the keeper runs against its own node; without them the browser still checks the Merkle path and reads each pair again.</li>
            </ul>
          </div>
          <div>
            <h2 className="t-h3">Revoking</h2>
            <p className="mt-6 text-[15px] leading-snug text-[var(--color-ink2)]">
              Checking approvals here never needs a signature. Closing an approval is a transaction from the wallet that gave it, setting the allowance to zero (for Permit2, through Permit2 itself). Do it
              from your wallet app or a site you already trust.
            </p>
            <p className="note mt-8">{LIMITS}</p>
          </div>
        </div>
      </section>
    </>
  );
}
