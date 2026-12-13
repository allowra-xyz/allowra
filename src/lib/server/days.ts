import "server-only";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";
import type { DayFile } from "@/lib/day";

/*
 * Day files: data/days/<day>.json.gz shipped with the build, plus ALLOWRA_DAYS_DIR (optional) where the keeper writes new
 * days on the server. Parsed once per process and kept on globalThis (pages and route handlers share one copy); a changed
 * directory listing is picked up on the next read after 60 s.
 */
type Cache = { at: number; sig: string; days: Map<number, DayFile> };
const g = globalThis as unknown as { __allowraDays?: Cache };

function dirs(): string[] {
  // ALLOWRA_DAYS_EXCLUSIVE=1 (local end-to-end runs) reads only ALLOWRA_DAYS_DIR, never the shipped mainnet days.
  const exclusive = process.env.ALLOWRA_DAYS_EXCLUSIVE === "1" && process.env.ALLOWRA_DAYS_DIR;
  const out = exclusive ? [] : [join(process.cwd(), "data", "days")];
  if (process.env.ALLOWRA_DAYS_DIR) out.unshift(process.env.ALLOWRA_DAYS_DIR);
  return out.filter((d) => existsSync(d));
}

function listing() {
  const files: string[] = [];
  for (const d of dirs()) for (const f of readdirSync(d)) if (/^\d+\.json\.gz$/.test(f)) files.push(join(d, f));
  return files;
}

export function allDays(): Map<number, DayFile> {
  const now = Date.now();
  const c = g.__allowraDays;
  if (c && now - c.at < 60_000) return c.days;
  const files = listing();
  const sig = files.map((f) => `${f}:${statSync(f).mtimeMs}`).join("|");
  if (c && c.sig === sig) {
    c.at = now;
    return c.days;
  }
  const days = new Map<number, DayFile>();
  for (const f of files) {
    try {
      const d = JSON.parse(gunzipSync(readFileSync(f)).toString("utf8")) as DayFile;
      if (d.format !== "allowra-day-1") continue;
      const prev = days.get(d.day);
      if (!prev || d.version > prev.version) days.set(d.day, d);
    } catch (e) {
      console.error("[allowra] day file unreadable:", f, e);
    }
  }
  g.__allowraDays = { at: now, sig, days };
  return days;
}

export function latestDay(): DayFile | null {
  const days = allDays();
  if (!days.size) return null;
  return days.get(Math.max(...days.keys())) ?? null;
}

export function dayList(): DayFile[] {
  return [...allDays().values()].sort((a, b) => b.day - a.day);
}
