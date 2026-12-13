import { HeroRing } from "@/components/site/HeroRing";

/* Black page head for inner pages: mono label, display heading, one paragraph, optional right column; a smaller ring on wide screens. */
export function PageHead({ label, title, children, aside, ring = true }: { label: string; title: string; children?: React.ReactNode; aside?: React.ReactNode; ring?: boolean }) {
  return (
    <section className="phead" data-testid="page-head">
      {ring ? (
        <div className="pointer-events-none absolute inset-y-0 right-0 hidden w-[52%] opacity-70 lg:block" aria-hidden="true">
          <HeroRing weights={[0.4, 0.3, 0.2, 0.1]} className="hero-canvas" still />
        </div>
      ) : null}
      <div className="wrap relative grid gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,0.62fr)] lg:items-end">
        <div>
          <p className="t-label rise text-[var(--color-neon)]">{label}</p>
          <h1 className="t-display rise d1 mt-5 max-w-[16ch]">{title}</h1>
          {children ? <div className="rise d2 mt-6 max-w-[600px] text-[16px] leading-snug text-white/80">{children}</div> : null}
        </div>
        {aside ? <div className="hero-rule rise d3">{aside}</div> : null}
      </div>
    </section>
  );
}
