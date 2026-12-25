import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/seo";
import { GUIDES } from "@/lib/guides";

/** Change a date only when the page's text changes. Google ignores dates that are always "today". */
export default function sitemap(): MetadataRoute.Sitemap {
  const page = (path: string, lastModified: string) => ({ url: `${SITE_URL}${path}`, lastModified });
  return [
    page("/", "2026-12-25"),
    page("/guides", "2026-12-25"),
    ...GUIDES.map((g) => page(`/guides/${g.slug}`, g.updated)),
    page("/contact", "2026-12-24"),
    page("/verify/LOOKUP", "2026-12-24"),
    page("/privacy", "2026-12-24"),
    page("/terms", "2026-11-30"),
  ];
}
