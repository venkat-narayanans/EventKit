import type { Metadata } from "next";
import { HomeClient } from "@/components/HomeClient";
import { SITE_FULL_TITLE, SITE_DESCRIPTION } from "@/lib/seo";

export const metadata: Metadata = {
  title: SITE_FULL_TITLE,
  description: SITE_DESCRIPTION,
  alternates: {
    canonical: "/",
  },
};

export default async function HomePage({
  searchParams,
}: {
  searchParams?: Promise<{ view?: string; event?: string }>;
}) {
  const query = await searchParams;
  return (
    <HomeClient
      initialView={query?.view}
      initialEventId={query?.event}
    />
  );
}
