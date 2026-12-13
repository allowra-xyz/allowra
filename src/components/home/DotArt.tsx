"use client";

import { useEffect, useRef } from "react";

/*
 * Small dot pictures for cards (reference: news cards with dotted particle images). Each is drawn from a seed (an address or
 * a day number) so the same spender always gets the same figure: a ring of dots whose density follows `weight` (0..1). Drawn
 * once; it drifts slowly only while hovered, and not at all under reduced motion.
 */
function rng(seed: string) {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619);
  return () => {
    h = Math.imul(h ^ (h >>> 15), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return ((h ^= h >>> 16) >>> 0) / 4294967296;
  };
}

export function DotArt({ seed, weight = 0.6, variant = "ring", className = "" }: { seed: string; weight?: number; variant?: "ring" | "grid" | "wave"; className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const ctx = c.getContext("2d");
    if (!ctx) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const r = rng(seed);
    const n = Math.round(380 + weight * 1600);
    const pts = Array.from({ length: n }, () => ({ a: r() * Math.PI * 2, d: r(), s: r(), k: r() }));
    const lobes = 3 + Math.floor(r() * 5);
    let t = 0;
    let raf = 0;
    let hover = false;
    const draw = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = c.clientWidth;
      const h = c.clientHeight;
      if (c.width !== Math.round(w * dpr)) {
        c.width = Math.round(w * dpr);
        c.height = Math.round(h * dpr);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = "#000";
      ctx.fillRect(0, 0, w, h);
      const cx = w / 2;
      const cy = h / 2;
      const R = Math.min(w, h) * 0.38;
      for (const p of pts) {
        let x: number, y: number;
        if (variant === "grid") {
          const cols = 48;
          const i = Math.floor(p.k * cols * 24);
          x = ((i % cols) + 0.5) * (w / cols);
          y = (Math.floor(i / cols) + 0.5) * (h / 24);
          const dd = Math.hypot(x - cx, y - cy) / (R * 1.4);
          if (dd > 1 || p.s > 1 - dd * 0.9) continue;
        } else if (variant === "wave") {
          x = p.k * w;
          y = cy + Math.sin(p.k * 9 + t + p.d * 0.6) * h * 0.18 * (0.4 + p.d) + (p.s - 0.5) * h * 0.18;
        } else {
          const rr = R * (0.55 + 0.45 * p.d) * (1 + 0.12 * Math.sin(lobes * p.a + t));
          x = cx + Math.cos(p.a + t * 0.05) * rr;
          y = cy + Math.sin(p.a + t * 0.05) * rr * 0.92;
        }
        const a = 0.35 + 0.65 * p.s;
        ctx.fillStyle = `rgba(204,255,0,${a.toFixed(2)})`;
        const sz = 0.7 + p.s * 1.5;
        ctx.fillRect(x, y, sz, sz);
      }
    };
    const loop = () => {
      t += 0.012;
      draw();
      raf = hover && !reduce ? requestAnimationFrame(loop) : 0;
    };
    draw();
    const parent = c.closest("a,article,div") as HTMLElement | null;
    const enter = () => {
      hover = true;
      if (!raf && !reduce) raf = requestAnimationFrame(loop);
    };
    const leave = () => {
      hover = false;
    };
    parent?.addEventListener("pointerenter", enter);
    parent?.addEventListener("pointerleave", leave);
    const ro = new ResizeObserver(draw);
    ro.observe(c);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      parent?.removeEventListener("pointerenter", enter);
      parent?.removeEventListener("pointerleave", leave);
    };
  }, [seed, weight, variant]);
  return <canvas ref={ref} className={`block h-full w-full ${className}`} aria-hidden="true" />;
}
