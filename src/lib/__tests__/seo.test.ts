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
import { GUIDES } from "@/lib/guides";
import { FAQ_ITEMS } from "@/lib/faq";
import { GET as llmsTxt } from "@/app/llms.txt/route";
import { generateMetadata as homeMetadata } from "@/app/page";
import { generateMetadata as verifyMetadata } from "@/app/verify/[code]/page";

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
    expect(org.name).toBe("Feztra");

    const app = buildSoftwareAppSchema();
    expect(app["@type"]).toBe("SoftwareApplication");
    expect(app.offers.price).toBe("0");

    const breadcrumbs = buildBreadcrumbSchema([
      { label: "Home", href: "/" },
      { label: "Privacy Policy", href: "/privacy" },
    ]);
    expect(breadcrumbs["@type"]).toBe("BreadcrumbList");
    expect(breadcrumbs.itemListElement).toHaveLength(2);
    expect(breadcrumbs.itemListElement[1].position).toBe(2);
  });

  it("lists every guide in the sitemap and llms.txt, with text short enough for a search result", async () => {
    const urls = sitemap().map((e) => e.url);
    const text = await llmsTxt().text();
    for (const guide of GUIDES) {
      expect(urls).toContain(`${SITE_URL}/guides/${guide.slug}`);
      expect(text).toContain(`${SITE_URL}/guides/${guide.slug}`);
      expect(`${guide.title} | Feztra`.length).toBeLessThanOrEqual(65);
      expect(guide.description.length).toBeLessThanOrEqual(170);
    }
    expect(text).toContain(FAQ_ITEMS[0].a);
  });

  it("keeps student pages and certificates with names out of search engines", async () => {
    const home = await homeMetadata({ searchParams: Promise.resolve({}) });
    expect(home.alternates?.canonical).toBe("/");
    expect(home.robots).toBeUndefined();
    const portal = await homeMetadata({ searchParams: Promise.resolve({ view: "portal", org: "abc" }) });
    expect(portal.robots).toEqual({ index: false, follow: false });

    const lookup = await verifyMetadata({ params: Promise.resolve({ code: "LOOKUP" }) });
    expect(lookup.robots).toBeUndefined();
    const certificate = await verifyMetadata({ params: Promise.resolve({ code: "FEST-2026-001" }) });
    expect(certificate.robots).toEqual({ index: false, follow: false });
  });

  it("validates contact form submissions strictly", () => {
    expect(
      validateContactPayload({
        name: "Dr. Priya Nair",
        email: "priya@college.edu",
        institution: "NIT Trichy",
        subject: "Campus Pro",
        message: "We would like to run our 3-day tech fest using Feztra.",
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
