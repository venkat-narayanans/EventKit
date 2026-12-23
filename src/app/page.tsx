import type { Metadata } from "next";
import { HomeClient } from "@/components/HomeClient";
import { SITE_FULL_TITLE, SITE_DESCRIPTION } from "@/lib/seo";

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
    alternates: {
      canonical: "/",
    },
    manifest: `/manifest.webmanifest${manifest.size ? `?${manifest}` : ""}`,
  };
}

export default async function HomePage({ searchParams }: HomePageProps) {
  const query = await searchParams;
  return (
    <HomeClient
      initialView={query?.view}
      initialEventId={query?.event}
    />
  );
}
