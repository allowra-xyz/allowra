import { allowPublic, tooMany } from "@/lib/guard";
import { bad, ok } from "@/lib/server/respond";
import { getStore } from "@/lib/server/store";
import { dayByNumber, latest, leafProof, treeOf } from "@/lib/server/view";
import { pairSlots } from "@/lib/slots.mjs";

export const dynamic = "force-dynamic";

/* GET /api/leaf?day=<n>&i=<index>: one leaf with its Merkle proof, its storage proof when the day file has one, and its slots. */
export async function GET(request: Request) {
  if (!(await allowPublic(getStore(), request, "leaf", 60, 2000))) return tooMany();
  const url = new URL(request.url);
  const dayQ = url.searchParams.get("day");
  const d = dayQ ? dayByNumber(Number(dayQ)) : latest();
  if (!d || !d.root) return bad("no such day");
  const i = Number(url.searchParams.get("i"));
  if (!Number.isInteger(i) || i < 0 || i >= d.leaves.length) return bad(`index must be 0..${d.leaves.length - 1}`);
  if (!treeOf(d).ok) return bad("the day file does not give its root");
  const l = d.leaves[i];
  const tk = d.tokens[l.t];
  const token = { address: tk.address, symbol: tk.symbol, decimals: tk.decimals, kind: tk.kind };
  return ok(
    {
      day: d.day, version: d.version, root: d.root, block: d.snapshot.block, stateRoot: d.snapshot.stateRoot, blockHash: d.snapshot.hash, leafCount: d.leafCount,
      leaf: { index: i, token, owner: l.o, spender: l.s, via: l.v, allowance: l.a, expiration: l.e, balance: l.b, effective: l.x, usdE8: l.u, proof: leafProof(d, i), stateProof: d.proofs?.[i] ?? null, ...pairSlots(tk.kind, { token: tk.address, owner: l.o, spender: l.s, via: l.v }) },
      provenIndexes: Object.keys(d.proofs ?? {}).map(Number).sort((a, b) => a - b),
    },
    60,
  );
}
