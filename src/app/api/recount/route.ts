import { isAddress } from "@/config/brand";
import { allowPublic, tooMany } from "@/lib/guard";
import { bad, ok } from "@/lib/server/respond";
import { getStore } from "@/lib/server/store";
import { latest, leafProof, leavesOf, treeOf } from "@/lib/server/view";
import { pairSlots } from "@/lib/slots.mjs";

export const dynamic = "force-dynamic";

/*
 * GET /api/recount?spender=0x…            the latest day's facts and how many leaves the spender has
 * GET /api/recount?spender=0x…&pick=1,7,… those leaves (positions among the spender's leaves, chosen by the browser), each
 *                                         with its Merkle proof, storage proof when the day file has one, and its slots
 */
export async function GET(request: Request) {
  if (!(await allowPublic(getStore(), request, "recount", 30, 1500))) return tooMany();
  const url = new URL(request.url);
  const spender = (url.searchParams.get("spender") ?? "").toLowerCase();
  if (!isAddress(spender)) return bad("spender must be a 0x address");
  const d = latest();
  if (!d || !d.root) return ok({ ready: false, reason: "No day has been counted on this server yet." }, 30);
  const t = treeOf(d);
  if (!t.ok) return ok({ ready: false, reason: "The day file's leaves do not give its root; it is not served." }, 30);
  const mine = leavesOf(d, (l) => l.s === spender, 100_000);
  const head = { ready: true, day: d.day, version: d.version, root: d.root, block: d.snapshot.block, stateRoot: d.snapshot.stateRoot, blockHash: d.snapshot.hash, count: mine.length, mode: d.chain?.mode ?? "dry-run" };
  const pick = url.searchParams.get("pick");
  if (!pick) return ok(head, 30);
  const pos = [...new Set(pick.split(",").map((x) => Number(x)))].filter((n) => Number.isInteger(n) && n >= 0 && n < mine.length).slice(0, 20);
  const leaves = pos.map((p) => {
    const l = mine[p];
    const token = { address: l.token.address, symbol: l.token.symbol, decimals: l.token.decimals, kind: l.token.kind };
    const slots = pairSlots(l.token.kind, { token: token.address, owner: l.o, spender: l.s, via: l.v });
    return {
      index: l.index, token, owner: l.o, spender: l.s, via: l.v, allowance: l.a, expiration: l.e, balance: l.b, effective: l.x, usdE8: l.u,
      proof: leafProof(d, l.index), stateProof: d.proofs?.[l.index] ?? null, ...slots,
    };
  });
  return ok({ ...head, leaves }, 30);
}
