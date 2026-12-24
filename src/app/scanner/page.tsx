import type { Metadata } from "next";
import { HomeClient } from "@/components/HomeClient";
import { SITE_DESCRIPTION } from "@/lib/seo";

export const metadata: Metadata = {
  title: "Gate QR Scanner — Feriapass Organizer Workspace",
  description: SITE_DESCRIPTION,
  alternates: {
    canonical: "/scanner",
  },
};

export default async function ScannerPage({
  searchParams,
}: {
  searchParams?: Promise<{ event?: string }>;
}) {
  const query = await searchParams;
  return (
    <HomeClient initialView="scanner" initialEventId={query?.event} />
  );
}
