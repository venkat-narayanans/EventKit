import { describe, it, expect } from "vitest";
import robots from "@/app/robots";
import sitemap from "@/app/sitemap";
import {
  buildOrganizationSchema,
  buildSoftwareAppSchema,
  buildBreadcrumbSchema,
  SITE_URL,
} from "../seo";
import { validateContactPayload } from "@/lib/contact";

describe("Production SEO, Structured Data & Contact Validation", () => {
  it("generates robots.txt rules with sitemap reference and disallowed private routes", () => {
    const r = robots();
    expect(r.sitemap).toBe(`${SITE_URL}/sitemap.xml`);
    const rules = Array.isArray(r.rules) ? r.rules[0] : r.rules;
    expect(rules.allow).toContain("/");
    expect(rules.disallow).toContain("/api/");
    expect(rules.disallow).toContain("/dashboard");
  });

  it("generates complete sitemap.xml URLs including legal, contact, and verify pages", () => {
    const entries = sitemap();
    const urls = entries.map((e) => e.url);
    expect(urls).toContain(`${SITE_URL}/`);
    expect(urls).toContain(`${SITE_URL}/contact`);
    expect(urls).toContain(`${SITE_URL}/privacy`);
    expect(urls).toContain(`${SITE_URL}/terms`);
    expect(urls).toContain(`${SITE_URL}/verify/LOOKUP`);
  });

  it("produces valid JSON-LD schemas for Organization, SoftwareApplication, and Breadcrumbs", () => {
    const org = buildOrganizationSchema();
    expect(org["@type"]).toBe("Organization");
    expect(org.name).toBe("FESTRA");

    const app = buildSoftwareAppSchema();
    expect(app["@type"]).toBe("SoftwareApplication");
    expect(app.offers.priceCurrency).toBe("INR");

    const breadcrumbs = buildBreadcrumbSchema([
      { label: "Home", href: "/" },
      { label: "Privacy Policy", href: "/privacy" },
    ]);
    expect(breadcrumbs["@type"]).toBe("BreadcrumbList");
    expect(breadcrumbs.itemListElement).toHaveLength(2);
    expect(breadcrumbs.itemListElement[1].position).toBe(2);
  });

  it("validates contact form submissions strictly", () => {
    expect(
      validateContactPayload({
        name: "Dr. Priya Nair",
        email: "priya@college.edu",
        institution: "NIT Trichy",
        subject: "Campus Pro",
        message: "We would like to run our 3-day tech fest using FESTRA.",
      }).valid
    ).toBe(true);

    expect(
      validateContactPayload({
        name: "A",
        email: "bad-email",
        message: "Short",
      }).valid
    ).toBe(false);
  });
});
