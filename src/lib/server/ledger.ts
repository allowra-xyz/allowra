import "server-only";
import { decodeFunctionResult, encodeFunctionData } from "viem";
import { CONTRACTS, ledgerLive } from "@/config/contracts";
import { LEDGER_ABI } from "@/lib/abi";
import { rpc } from "@/lib/feeds/rpc";
import { cacheGet, cacheSet } from "@/lib/server/cache";

/*
 * What AllowraLedger itself says, read from the chain (cached 60 s). Before deployment this returns { live: false } and pages
 * say "not deployed yet"; nothing is filled in from the day files.
 */
export type ChainDay = {
  day: number;
  version: number;
  root: string;
  stateRoot: string;
  fileSha256: string;
  snapshotBlock: number;
  snapshotTime: number;
  publishBlock: number;
  leafCount: number;
  faults: number;
  provenMask: number;
  sampleState: number;
};
export type LedgerState = { live: false } | { live: true; address: string; publishedCount: number; days: ChainDay[]; error: string | null };

async function call(fn: string, args: unknown[] = []) {
  const data = encodeFunctionData({ abi: LEDGER_ABI, functionName: fn, args } as never);
  const r = await rpc<string>("eth_call", [{ to: CONTRACTS.ledger, data }, "latest"]);
  return decodeFunctionResult({ abi: LEDGER_ABI, functionName: fn, data: r as `0x${string}` } as never) as unknown;
}

export async function ledgerState(): Promise<LedgerState> {
  if (!ledgerLive()) return { live: false };
  const hit = await cacheGet("ledger:v1");
  if (hit) return JSON.parse(hit);
  try {
    const list = ((await call("publishedDays")) as number[]).map(Number);
    const recent = list.slice(-30);
    const days: ChainDay[] = [];
    for (const day of recent.reverse()) {
      const [v, d] = (await call("currentDay", [day])) as [number, Record<string, bigint | number | string>];
      days.push({
        day, version: Number(v), root: String(d.root), stateRoot: String(d.stateRoot), fileSha256: String(d.fileSha256), snapshotBlock: Number(d.snapshotBlock), snapshotTime: Number(d.snapshotTime),
        publishBlock: Number(d.publishBlock), leafCount: Number(d.leafCount), faults: Number(d.faults), provenMask: Number(d.provenMask), sampleState: Number(d.sampleState),
      });
    }
    const out: LedgerState = { live: true, address: CONTRACTS.ledger, publishedCount: list.length, days, error: null };
    await cacheSet("ledger:v1", JSON.stringify(out), 60);
    return out;
  } catch {
    return { live: true, address: CONTRACTS.ledger, publishedCount: 0, days: [], error: "The contract could not be read just now." };
  }
}
