import type { Metadata } from "next";
import { HomeClient } from "@/components/HomeClient";
import { SITE_DESCRIPTION } from "@/lib/seo";

export const metadata: Metadata = {
  title: "Gate QR Scanner — FESTRA Organizer Workspace",
  description: SITE_DESCRIPTION,
  alternates: {
    canonical: "/scanner",
  },
};

export default function ScannerPage({
  searchParams,
}: {
  searchParams?: { event?: string };
}) {
  return (
    <HomeClient initialView="scanner" initialEventId={searchParams?.event} />
  );
}
