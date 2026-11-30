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

export default function HomePage({
  searchParams,
}: {
  searchParams?: { view?: string; event?: string };
}) {
  return (
    <HomeClient
      initialView={searchParams?.view}
      initialEventId={searchParams?.event}
    />
  );
}
