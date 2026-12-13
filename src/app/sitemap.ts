import type { MetadataRoute } from "next";
import { BRAND } from "@/config/brand";

export default function sitemap(): MetadataRoute.Sitemap {
  return ["", "/spenders", "/address", "/evidence", "/method", "/roadmap", "/token"].map((p) => ({ url: `${BRAND.url}${p}`, changeFrequency: "daily" as const }));
}
