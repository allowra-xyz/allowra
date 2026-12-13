"use client";

/* Hero call to action: scrolls to the recount panel and starts a recount of the top spender. */
export function RecountTopButton({ disabled }: { disabled?: boolean }) {
  return (
    <button
      type="button"
      className="btn btn-white"
      disabled={disabled}
      data-testid="hero-recount"
      onClick={() => {
        document.getElementById("recount")?.scrollIntoView({ behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" });
        window.dispatchEvent(new Event("allowra:recount"));
      }}
    >
      Recount the top spender
    </button>
  );
}
