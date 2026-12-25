export const SITE_URL = (
  process.env.NEXT_PUBLIC_SITE_URL || "https://feztra.online"
).replace(/\/$/, "");

export const SITE_NAME = "Feztra";
export const SITE_FULL_TITLE =
  "Feztra: event software for college fests and hackathons";
export const SITE_DESCRIPTION =
  "Feztra runs college fests and hackathons. Students register and get a QR pass, volunteers scan it at every desk, and results, certificates and the NAAC report come from the same record.";

export interface BreadcrumbItem {
  label: string;
  href: string;
}

export function buildOrganizationSchema() {
  return {
    "@context": "https://schema.org",
    "@type": "Organization",
    "@id": `${SITE_URL}/#organization`,
    name: SITE_NAME,
    legalName: "Feztra",
    url: SITE_URL,
    logo: `${SITE_URL}/icon-512.png`,
    description: SITE_DESCRIPTION,
    contactPoint: {
      "@type": "ContactPoint",
      contactType: "customer support",
      url: `${SITE_URL}/contact`,
      availableLanguage: ["English"],
    },
    sameAs: ["https://github.com/venkat-narayanans/EventKit"],
  };
}

/** Tells Google which name to print above the address in its results. */
export function buildWebSiteSchema() {
  return {
    "@context": "https://schema.org",
    "@type": "WebSite",
    name: SITE_NAME,
    alternateName: ["Feztra Online", "feztra.online"],
    url: `${SITE_URL}/`,
    inLanguage: "en-IN",
    publisher: { "@id": `${SITE_URL}/#organization` },
  };
}

export function buildFaqSchema(items: Array<{ q: string; a: string }>) {
  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: items.map(({ q, a }) => ({
      "@type": "Question",
      name: q,
      acceptedAnswer: { "@type": "Answer", text: a },
    })),
  };
}

export function buildSoftwareAppSchema() {
  return {
    "@context": "https://schema.org",
    "@type": "SoftwareApplication",
    name: SITE_NAME,
    applicationCategory: "BusinessApplication",
    applicationSubCategory: "Event management software",
    operatingSystem: "Web",
    publisher: { "@id": `${SITE_URL}/#organization` },
    url: SITE_URL,
    description: SITE_DESCRIPTION,
    offers: {
      "@type": "Offer",
      priceCurrency: "INR",
      price: "0",
    },
  };
}

export function buildBreadcrumbSchema(items: BreadcrumbItem[]) {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: items.map((item, idx) => ({
      "@type": "ListItem",
      position: idx + 1,
      name: item.label,
      item: item.href.startsWith("http") ? item.href : `${SITE_URL}${item.href}`,
    })),
  };
}

export function buildArticleSchema(guide: { slug: string; heading: string; description: string; updated: string }) {
  return {
    "@context": "https://schema.org",
    "@type": "Article",
    headline: guide.heading,
    description: guide.description,
    dateModified: guide.updated,
    datePublished: "2026-12-25",
    inLanguage: "en-IN",
    image: `${SITE_URL}/opengraph-image`,
    mainEntityOfPage: `${SITE_URL}/guides/${guide.slug}`,
    author: { "@id": `${SITE_URL}/#organization` },
    publisher: { "@id": `${SITE_URL}/#organization` },
  };
}
