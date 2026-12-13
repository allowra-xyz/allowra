import { allowPublic, tooMany } from "@/lib/guard";
import { ok } from "@/lib/server/respond";
import { getStore } from "@/lib/server/store";
import { boardRows, latest, summary } from "@/lib/server/view";

export const dynamic = "force-dynamic";

/* GET /api/board: the latest day's spender board as JSON (the same rows /spenders shows). */
export async function GET(request: Request) {
  if (!(await allowPublic(getStore(), request, "board", 20, 600))) return tooMany();
  const d = latest();
  if (!d) return ok({ ready: false }, 60);
  return ok({ ready: true, day: summary(d), spenders: boardRows(d, 200) }, 60);
}
