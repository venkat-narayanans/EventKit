export const SITE_URL = (
  process.env.NEXT_PUBLIC_SITE_URL || "https://festra.app"
).replace(/\/$/, "");

export const SITE_NAME = "FESTRA";
export const SITE_FULL_TITLE =
  "FESTRA — Campus Event Operations & Hackathon Platform";
export const SITE_DESCRIPTION =
  "The unified operating system for college hackathons, technical symposiums, and paper presentations. Printable QR entrance posters, offline gate check-in, Git commit verification, Gaussian Z-score judging, bulk certificates, and NAAC IQAC dossiers.";

export interface BreadcrumbItem {
  label: string;
  href: string;
}

export function buildOrganizationSchema() {
  return {
    "@context": "https://schema.org",
    "@type": "Organization",
    name: SITE_NAME,
    legalName: "FESTRA Campus Event Engine",
    url: SITE_URL,
    logo: `${SITE_URL}/opengraph-image`,
    description: SITE_DESCRIPTION,
    contactPoint: {
      "@type": "ContactPoint",
      contactType: "customer support",
      email: "support@festra.app",
      url: `${SITE_URL}/contact`,
      availableLanguage: ["English"],
    },
    sameAs: ["https://github.com/venkat-narayanans/EventKit"],
  };
}

export function buildSoftwareAppSchema() {
  return {
    "@context": "https://schema.org",
    "@type": "SoftwareApplication",
    name: SITE_NAME,
    applicationCategory: "BusinessApplication",
    operatingSystem: "Web",
    url: SITE_URL,
    description: SITE_DESCRIPTION,
    offers: {
      "@type": "AggregateOffer",
      priceCurrency: "INR",
      lowPrice: "2999",
      highPrice: "24999",
      offerCount: "3",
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
