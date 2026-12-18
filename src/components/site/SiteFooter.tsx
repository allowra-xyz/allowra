import Link from "next/link";
import { BRAND, CHAIN, hasGithub } from "@/config/brand";
import { FOOTER } from "@/config/nav";
import { Wordmark } from "@/components/site/Mark";
import { CaPill } from "@/components/site/CaPill";
import { GithubIcon, XIcon } from "@/components/site/Icons";
import { ledgerLive } from "@/config/contracts";

/* Footer: dark band like the reference (logo + one action on the left, mono-headed link columns, a thin bottom row). */
export function SiteFooter() {
  return (
    <footer className="foot" data-testid="site-footer">
      <div className="wrap pb-8 pt-16">
        <div className="grid gap-12 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,2fr)]">
          <div className="grid content-start gap-6">
            <Link href="/" aria-label={`${BRAND.name} home`} className="text-white">
              <Wordmark size={26} accent="var(--color-neon)" />
            </Link>
            <p className="max-w-[40ch] text-[15px] leading-snug text-white/70">{BRAND.tagline}</p>
            <div>
              <Link href="/address" className="btn btn-white">
                Check your approvals
              </Link>
            </div>
            <div className="max-w-[420px]">
              <CaPill testid="ca-pill-footer" />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-10 sm:grid-cols-3">
            {FOOTER.map((c) => (
              <div key={c.title}>
                <p className="t-label text-[14px] text-white">{c.title}</p>
                <ul className="mt-5 grid gap-3 text-[15px]">
                  {c.links.map((l) => (
                    <li key={l.href}>
                      <Link href={l.href}>{l.label}</Link>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </div>
        <div className="mt-16 flex flex-wrap items-center justify-between gap-4 border-t border-white/15 pt-6 text-[13px] text-white/60">
          <p>
            {BRAND.name} reads {CHAIN.name} (chain id {CHAIN.id}). {ledgerLive() ? "The AllowraLedger contract is deployed; each day shows whether its root is published." : "AllowraLedger is not deployed yet."} A small number is not a
            safety guarantee.
          </p>
          <div className="flex items-center gap-4">
            {BRAND.hasX ? (
              <a href={BRAND.x} target="_blank" rel="noreferrer" aria-label={`${BRAND.name} on X`}>
                <XIcon size={16} />
              </a>
            ) : null}
            {hasGithub ? (
              <a href={BRAND.github} target="_blank" rel="noreferrer" aria-label="Source on GitHub">
                <GithubIcon size={16} />
              </a>
            ) : null}
            <span>{BRAND.symbol}</span>
          </div>
        </div>
      </div>
    </footer>
  );
}
