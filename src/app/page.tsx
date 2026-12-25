import type { Metadata } from "next";
import { HomeClient } from "@/components/HomeClient";
import { SITE_FULL_TITLE, SITE_DESCRIPTION, buildFaqSchema, buildWebSiteSchema } from "@/lib/seo";
import { FAQ_ITEMS } from "@/lib/faq";
import { JsonLd } from "@/components/JsonLd";

interface HomePageProps {
  searchParams?: Promise<{ view?: string; event?: string; org?: string }>;
}

export async function generateMetadata({ searchParams }: HomePageProps): Promise<Metadata> {
  const { view, event, org } = (await searchParams) || {};
  const manifest = new URLSearchParams();
  if (view === "portal") {
    manifest.set("view", "portal");
    if (org) manifest.set("org", String(org));
    else if (event) manifest.set("event", String(event));
  }
  return {
    title: SITE_FULL_TITLE,
    description: SITE_DESCRIPTION,
    // Student and organiser screens live on this address too. Only the public page is for search
    // engines: a college's events are shown to people who scanned that college's poster.
    ...(view || event || org
      ? { robots: { index: false, follow: false } }
      : { alternates: { canonical: "/" } }),
    manifest: `/manifest.webmanifest${manifest.size ? `?${manifest}` : ""}`,
  };
}

export default async function HomePage({ searchParams }: HomePageProps) {
  const query = await searchParams;
  return (
    <>
      <JsonLd data={buildWebSiteSchema()} />
      <JsonLd data={buildFaqSchema(FAQ_ITEMS)} />
      <HomeClient
        initialView={query?.view}
        initialEventId={query?.event}
      />
    </>
  );
}
