"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { MENUS } from "@/config/nav";
import { Wordmark } from "@/components/site/Mark";
import { CloseIcon, MenuIcon, SearchIcon } from "@/components/site/Icons";
import { NavWallet } from "@/components/wallet/WalletButton";
import { CaPill } from "@/components/site/CaPill";

const ADDRESS = /^0x[0-9a-fA-F]{40}$/;

const Chevron = () => (
  <svg className="chev" width="10" height="6" viewBox="0 0 10 6" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
    <path d="M1 1l4 4 4-4" />
  </svg>
);

/*
 * Header: two floating pills over the page (reference: absolute header with a left pill for the logo and menus and a right
 * pill for search and the call to action). It slides away while scrolling down and returns on any scroll up
 * (transform 0.32s cubic-bezier(0.2, 0.7, 0.2, 1)), and stays while a menu is open.
 */
export function SiteHeader() {
  const path = usePathname();
  const router = useRouter();
  const [menu, setMenu] = useState<number | null>(null);
  const [openOn, setOpenOn] = useState<string | null>(null);
  const mobileOpen = openOn === path;
  const [hidden, setHidden] = useState(false);
  const [searchOn, setSearchOn] = useState(false);
  const [q, setQ] = useState("");
  const [bad, setBad] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const lastY = useRef(0);

  useEffect(() => {
    lastY.current = window.scrollY;
    const onScroll = () => {
      const y = window.scrollY;
      const dy = y - lastY.current;
      if (Math.abs(dy) < 4) return;
      setHidden(dy > 0 && y > 120);
      lastY.current = y;
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  useEffect(() => {
    if (menu === null) return;
    const onDown = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setMenu(null);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setMenu(null);
    document.addEventListener("pointerdown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [menu]);

  // menus close on navigation
  const [menuPath, setMenuPath] = useState(path);
  if (menuPath !== path) {
    setMenuPath(path);
    setMenu(null);
    setSearchOn(false);
  }

  function go(e: React.FormEvent) {
    e.preventDefault();
    const v = q.trim();
    if (!ADDRESS.test(v)) return setBad(true);
    setBad(false);
    setQ("");
    router.push(`/address/${v.toLowerCase()}`);
  }

  return (
    <header className={`hdr ${hidden && menu === null && !searchOn ? "hide" : ""}`} data-testid="site-header">
      <div className="hdr-in" ref={root}>
        <div className="relative">
          <div className="pill">
            <Link href="/" className="pill-logo" aria-label="ALLOWRA home" data-testid="logo">
              <Wordmark size={20} />
            </Link>
            <nav aria-label="Main" className="hidden lg:block">
              <ul className="flex items-center gap-0.5">
                {MENUS.map((m, i) => (
                  <li key={m.label}>
                    <button type="button" className="navbtn" aria-expanded={menu === i} aria-haspopup="true" onClick={() => setMenu(menu === i ? null : i)} data-testid={`menu-${m.label.toLowerCase()}`}>
                      {m.label} <Chevron />
                    </button>
                  </li>
                ))}
                <li>
                  <Link href="/spenders" className="navbtn">Board</Link>
                </li>
              </ul>
            </nav>
          </div>
          {menu !== null ? (
            <div className="drop hidden lg:block" role="menu" data-testid="nav-drop">
              <div className="grid grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] gap-5">
                <Link href={MENUS[menu].card.href} className="drop-card" role="menuitem">
                  <span className="t-h4">{MENUS[menu].card.label}</span>
                  <span className="mt-2 text-[14px] leading-snug text-white/75">{MENUS[menu].card.note}</span>
                  <span className="lnk mt-auto pt-6 text-[var(--color-neon)]">
                    Open <span className="ar">→</span>
                  </span>
                </Link>
                <div>
                  <p className="t-tiny mb-2 text-[var(--color-mute)]">{MENUS[menu].label}</p>
                  <ul>
                    {MENUS[menu].links.map((l) => (
                      <li key={l.href}>
                        <Link href={l.href} className="drop-link" role="menuitem">
                          <span className="dl-t text-[14px] font-semibold">{l.label}</span>
                          <span className="text-[12.5px] text-[var(--color-mute)]">{l.note}</span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            </div>
          ) : null}
        </div>

        <div className="relative">
          <div className="pill">
            <button type="button" className="navbtn hidden sm:inline-flex" aria-label="Check an address" aria-expanded={searchOn} onClick={() => setSearchOn((v) => !v)} data-testid="search-toggle">
              <SearchIcon size={15} />
            </button>
            <Link href="/address" className="navbtn hidden xl:inline-flex">My approvals</Link>
            <NavWallet label="Connect" />
            <button type="button" className="navbtn lg:hidden" aria-label="Open menu" onClick={() => setOpenOn(path)} data-testid="menu-open">
              <MenuIcon size={18} />
            </button>
          </div>
          {searchOn ? (
            <form onSubmit={go} className="drop !left-auto right-0 !min-w-[min(420px,calc(100vw-32px))]" data-testid="search-pop">
              <label className="t-tiny text-[var(--color-mute)]" htmlFor="hdr-q">
                Check an address
              </label>
              <div className="mt-2 flex gap-2">
                <input id="hdr-q" autoFocus className="field" placeholder="0x… wallet address" value={q} onChange={(e) => setQ(e.target.value)} spellCheck={false} autoComplete="off" />
                <button className="btn btn-dark" type="submit">
                  Check
                </button>
              </div>
              {bad ? <p className="mt-2 text-[13px] text-[var(--color-bad)]">Enter a 0x address of 40 hex characters.</p> : <p className="mt-2 text-[12.5px] text-[var(--color-mute)]">Read live from the chain. No wallet needed.</p>}
            </form>
          ) : null}
        </div>
      </div>

      {mobileOpen ? (
        <div className="mmenu lg:hidden" role="dialog" aria-modal="true" aria-label="Menu" data-testid="mobile-menu">
          <div className="flex items-center justify-between">
            <div className="pill">
              <Link href="/" className="pill-logo" onClick={() => setOpenOn(null)}>
                <Wordmark size={20} />
              </Link>
            </div>
            <div className="pill">
              <button type="button" className="navbtn" aria-label="Close menu" onClick={() => setOpenOn(null)}>
                <CloseIcon size={18} />
              </button>
            </div>
          </div>
          <div className="mt-10 grid grid-cols-2 gap-x-6 gap-y-10">
            {MENUS.map((m) => (
              <div key={m.label}>
                <p className="t-label text-white">{m.label}</p>
                <ul className="mt-4 grid gap-3">
                  {[m.card, ...m.links].map((l) => (
                    <li key={l.href}>
                      <Link href={l.href} className="text-[16px] text-white/85 hover:text-[var(--color-neon)]" onClick={() => setOpenOn(null)}>
                        {l.label}
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
          <div className="mt-10">
            <CaPill />
          </div>
        </div>
      ) : null}
    </header>
  );
}
