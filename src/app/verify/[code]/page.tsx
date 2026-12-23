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
      ? "Verify the authenticity and cryptographic hash of any FESTRA-issued hackathon or symposium certificate."
      : `Inspect cryptographic verification proof and recipient details for FESTRA credential ${decoded}.`,
    alternates: {
      canonical: `/verify/${encodeURIComponent(decoded)}`,
    },
  };
}

export default async function VerifyCertificatePage({ params }: VerifyPageProps) {
  return <VerifyCertificateClient code={(await params).code} />;
}
