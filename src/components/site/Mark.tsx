import { BRAND } from "@/config/brand";

/*
 * The ALLOWRA mark: twelve dots on a ring, one of them filled larger (one spender among many). Drawn here until the owner
 * sends the real logo (referensi/tools/apply-owner-assets.mjs swaps it). Colour follows currentColor; `accent` fills the
 * larger dot.
 */
export function Mark({ size = 22, accent = "currentColor" }: { size?: number; accent?: string }) {
  const dots = Array.from({ length: 12 }, (_, i) => {
    const a = (i / 12) * Math.PI * 2 - Math.PI / 2;
    return { x: 12 + Math.cos(a) * 8.6, y: 12 + Math.sin(a) * 8.6, big: i === 0 };
  });
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      {dots.map((d, i) => (
        <circle key={i} cx={d.x.toFixed(2)} cy={d.y.toFixed(2)} r={d.big ? 2.6 : 1.45} fill={d.big ? accent : "currentColor"} />
      ))}
      <circle cx="12" cy="12" r="2.1" fill="currentColor" />
    </svg>
  );
}

export function Wordmark({ size = 22, accent }: { size?: number; accent?: string }) {
  return (
    <span className="inline-flex items-center gap-2" aria-label={BRAND.name}>
      <Mark size={size} accent={accent} />
      <span aria-hidden="true" style={{ fontWeight: 700, fontSize: size * 0.82, letterSpacing: "-0.03em", lineHeight: 1 }}>
        {BRAND.name}
      </span>
    </span>
  );
}
