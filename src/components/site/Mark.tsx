import { BRAND } from "@/config/brand";

/*
 * The ALLOWRA mark: the owner's artwork (public/brand/allowra-mark.webp, written by scripts/make-assets.mjs --from) used as a CSS
 * mask, so it follows currentColor and reads on dark and on light surfaces.
 */
const MASK = "url(/brand/allowra-mark.webp) center / contain no-repeat";
export function Mark({ size = 22, accent = "currentColor" }: { size?: number; accent?: string }) {
  return (
    <span aria-hidden="true" className="inline-block shrink-0" style={{ width: size, height: size, backgroundColor: accent, mask: MASK, WebkitMask: MASK }} />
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
