import { isAddress } from "@/config/brand";
import { allowPublic, tooMany } from "@/lib/guard";
import { bad, ok } from "@/lib/server/respond";
import { getStore } from "@/lib/server/store";
import { latest, leavesOf } from "@/lib/server/view";

export const dynamic = "force-dynamic";

/* GET /api/address/0x…: the open approvals of one wallet in the latest day file (the page then reads each one live). */
export async function GET(request: Request, { params }: { params: Promise<{ a: string }> }) {
  if (!(await allowPublic(getStore(), request, "address", 30, 1500))) return tooMany();
  const a = (await params).a.toLowerCase();
  if (!isAddress(a)) return bad("address must be 0x + 40 hex");
  const d = latest();
  if (!d) return ok({ ready: false }, 30);
  const rows = leavesOf(d, (l) => l.o === a, 2000).map((l) => ({ token: { address: l.token.address, symbol: l.token.symbol, decimals: l.token.decimals, kind: l.token.kind, priceE8: l.token.priceE8, multiplier: l.token.multiplier }, spender: l.s, via: l.v, allowance: l.a, expiration: l.e, balance: l.b, effective: l.x, usdE8: l.u, index: l.index }));
  return ok({ ready: true, day: d.day, block: d.snapshot.block, timestamp: d.snapshot.timestamp, rows }, 30);
}
