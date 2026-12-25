import type { Metadata } from "next";
import { VerifyCertificateClient } from "@/components/verify/VerifyCertificateClient";

interface VerifyPageProps {
  params: Promise<{ code: string }>;
}

function safeDecodeCode(raw: string): string {
  try {
    return decodeURIComponent(raw || "LOOKUP").trim().slice(0, 120) || "LOOKUP";
  } catch {
    return (raw || "LOOKUP").trim().slice(0, 120) || "LOOKUP";
  }
}

export async function generateMetadata({
  params,
}: VerifyPageProps): Promise<Metadata> {
  const decoded = safeDecodeCode((await params).code);
  const isLookup = decoded === "LOOKUP";

  return {
    title: isLookup
      ? "Verify Certificate"
      : `Verify Certificate ${decoded}`,
    description: isLookup
      ? "Check whether a certificate was issued through Feztra."
      : `Check certificate ${decoded}: who it was issued to, and for which event.`,
    // A certificate carries a student's name, so only the empty check page may be listed.
    ...(isLookup
      ? { alternates: { canonical: "/verify/LOOKUP" } }
      : { robots: { index: false, follow: false } }),
  };
}

export default async function VerifyCertificatePage({ params }: VerifyPageProps) {
  return <VerifyCertificateClient code={(await params).code} />;
}
