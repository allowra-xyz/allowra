import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { CHAIN } from "@/config/brand";
import { PARAMS } from "@/config/contracts";
import { DeployPanel } from "@/components/deploy/DeployPanel";
import { CREATION } from "@/lib/abi";

export const dynamic = "force-dynamic";
export const metadata = { title: "Deploy AllowraLedger (local)", robots: { index: false, follow: false } };

// Owner tool, local only: on any public host this route is a 404.
const LOCAL_HOST = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/;

export default async function DeployPage() {
  const host = (await headers()).get("host") ?? "";
  if (!LOCAL_HOST.test(host)) notFound();
  const rows: [string, string][] = [
    ["permit2", PARAMS.permit2],
    ["weth", PARAMS.weth],
    ["usdg", PARAMS.usdg],
    ["stockFactory", PARAMS.stockFactory],
    ["stockProxyCodehash", PARAMS.stockProxyCodehash],
    ["stock layout (balances, allowances)", `${PARAMS.layouts.stock.balanceBase}, ${PARAMS.layouts.stock.allowanceBase}`],
    ["weth layout", `${PARAMS.layouts.weth.balanceBase}, ${PARAMS.layouts.weth.allowanceBase}`],
    ["usdg layout", `${PARAMS.layouts.usdg.balanceBase}, ${PARAMS.layouts.usdg.allowanceBase}`],
    ["permit2 allowance base", PARAMS.layouts.permit2AllowanceBase],
  ];
  return (
    <div className="phead min-h-screen">
      <div className="wrap max-w-[980px]">
        <p className="t-label text-[var(--color-neon)]">Owner tool, localhost only</p>
        <h1 className="t-display mt-4">Deploy AllowraLedger</h1>
        <p className="mt-4 max-w-[680px] text-white/80">
          Sends the creation code from src/lib/contracts/bytecode.json with the constructor arguments below to {CHAIN.name} (chain id {CHAIN.id}) from your own wallet. The
          publisher is the keeper&apos;s address; it is fixed forever. After deployment, put the address, block and tx in src/config/contracts.ts (DEPLOYED) and run the explorer kit.
        </p>
        <div className="mt-8 grid gap-2 rounded border border-white/20 p-5 text-[13.5px]">
          {rows.map(([k, v]) => (
            <p key={k} className="grid gap-1 sm:grid-cols-[260px_minmax(0,1fr)]">
              <span className="t-tiny text-white/60">{k}</span>
              <span className="mono break-all">{v}</span>
            </p>
          ))}
          <p className="grid gap-1 sm:grid-cols-[260px_minmax(0,1fr)]">
            <span className="t-tiny text-white/60">creation code sha256</span>
            <span className="mono break-all text-[var(--color-neon)]" data-testid="creation-sha">
              {CREATION.creationSha256}
            </span>
          </p>
        </div>
        <DeployPanel />
      </div>
    </div>
  );
}
