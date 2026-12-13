import type { Metadata } from "next";
import { BRAND, CHAIN, hasGithub } from "@/config/brand";
import { ledgerSentence } from "@/config/contracts";

/** Share image version: bump when src/app/opengraph-image.jpg changes. */
export const OG_V = "2f0f59b2";
export const OG_ALT = `${BRAND.name}: how many dollars each spender contract on Robinhood Chain could pull from open approvals.`;

export const HOME_TITLE = `${BRAND.name} | Open approvals on Robinhood Chain, counted per spender in dollars`;
export const HOME_DESCRIPTION = `${BRAND.description} ${ledgerSentence()}`;

/** The sentence every result carries. */
export const LIMITS =
  "A small number is not a safety guarantee, and a large number is not proof that anything is wrong. The figure is what the spender could transfer at the snapshot block if its code or keys allowed it; it says nothing about whether they do.";

export function pageMeta({ path, title, description, noindex = false }: { path: string; title: string; description: string; noindex?: boolean }): Metadata {
  const url = `${BRAND.url}${path === "/" ? "" : path}`;
  const images = [{ url: `/opengraph-image.jpg?v=${OG_V}`, width: 1200, height: 630, alt: OG_ALT }];
  return {
    title: { absolute: title },
    description,
    alternates: { canonical: url },
    openGraph: { type: "website", url, siteName: BRAND.name, title, description, locale: "en_US", images },
    twitter: {
      card: "summary_large_image",
      ...(BRAND.hasX ? { site: BRAND.xHandle, creator: BRAND.xHandle } : {}),
      title,
      description,
      images: [{ url: `/opengraph-image.jpg?v=${OG_V}`, alt: OG_ALT }],
    },
    robots: noindex ? { index: false, follow: true } : undefined,
  };
}

export const siteLd = {
  "@context": "https://schema.org",
  "@type": "WebSite",
  name: BRAND.name,
  url: BRAND.url,
  description: BRAND.description,
  ...(BRAND.hasX || hasGithub ? { sameAs: [...(BRAND.hasX ? [BRAND.x] : []), ...(hasGithub ? [BRAND.github] : [])] } : {}),
  about: { "@type": "Thing", name: `Token approvals on ${CHAIN.name}` },
};

export function faqLd(items: { q: string; a: string }[]) {
  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: items.map((i) => ({ "@type": "Question", name: i.q, acceptedAnswer: { "@type": "Answer", text: i.a } })),
  };
}

/** JSON-LD as an inline script body; "<" escaped so text can never close the tag. */
export const ldJson = (data: unknown) => ({ __html: JSON.stringify(data).replace(/</g, "\\u003c") });
