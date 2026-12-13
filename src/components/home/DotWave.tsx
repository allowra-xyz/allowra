"use client";

import { useEffect, useRef } from "react";

/*
 * The closing band's moving dot wave (reference: a particle wave behind the giant closing heading). A field of dots in a
 * perspective grid, lifted by two travelling sine waves; green on black. Pauses off screen, on hidden tabs and under reduced
 * motion (one still frame).
 */
export function DotWave() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const ctx = c.getContext("2d");
    if (!ctx) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let raf = 0;
    let t = 0;
    let vis = true;
    const COLS = 90;
    const ROWS = 34;
    const draw = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 1.75);
      const w = c.clientWidth;
      const h = c.clientHeight;
      if (c.width !== Math.round(w * dpr)) {
        c.width = Math.round(w * dpr);
        c.height = Math.round(h * dpr);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      for (let r = 0; r < ROWS; r++) {
        const z = r / (ROWS - 1);
        const persp = 0.35 + z * 0.65;
        for (let i = 0; i < COLS; i++) {
          const u = i / (COLS - 1);
          const x = w / 2 + (u - 0.5) * w * 1.25 * persp;
          const lift = Math.sin(u * 7 + t * 1.1 + z * 2.2) * 0.5 + Math.sin(u * 3.1 - t * 0.7 + z * 4) * 0.5;
          const y = h * 0.42 + z * h * 0.55 - lift * h * 0.12 * persp;
          const a = (0.15 + 0.75 * z) * (0.55 + 0.45 * (lift * 0.5 + 0.5));
          ctx.fillStyle = `rgba(204,255,0,${a.toFixed(2)})`;
          const s = 0.8 + persp * 1.6;
          ctx.fillRect(x, y, s, s);
        }
      }
    };
    const loop = () => {
      raf = 0;
      t += 0.016;
      draw();
      if (vis && !reduce && !document.hidden) raf = requestAnimationFrame(loop);
    };
    const kick = () => {
      if (!raf && vis && !reduce && !document.hidden) raf = requestAnimationFrame(loop);
    };
    draw();
    const io = new IntersectionObserver(([e]) => {
      vis = e.isIntersecting;
      kick();
    });
    io.observe(c);
    document.addEventListener("visibilitychange", kick);
    const ro = new ResizeObserver(draw);
    ro.observe(c);
    return () => {
      cancelAnimationFrame(raf);
      io.disconnect();
      ro.disconnect();
      document.removeEventListener("visibilitychange", kick);
    };
  }, []);
  return <canvas ref={ref} className="pointer-events-none absolute inset-0 h-full w-full" aria-hidden="true" data-testid="dot-wave" />;
}
