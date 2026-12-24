export const SITE_URL = (
  process.env.NEXT_PUBLIC_SITE_URL || "https://festra.app"
).replace(/\/$/, "");

export const SITE_NAME = "Feriapass";
export const SITE_FULL_TITLE =
  "Feriapass: event software for college fests and hackathons";
export const SITE_DESCRIPTION =
  "Feriapass runs college fests and hackathons. Students register and get a QR pass, volunteers scan it at every desk, and results, certificates and the NAAC report come from the same record.";

export interface BreadcrumbItem {
  label: string;
  href: string;
}

export function buildOrganizationSchema() {
  return {
    "@context": "https://schema.org",
    "@type": "Organization",
    name: SITE_NAME,
    legalName: "Feriapass",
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
