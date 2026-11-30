import type { Metadata } from "next";
import { VerifyCertificateClient } from "@/components/verify/VerifyCertificateClient";

interface VerifyPageProps {
  params: { code: string };
}

export async function generateMetadata({
  params,
}: VerifyPageProps): Promise<Metadata> {
  const decoded = decodeURIComponent(params.code || "LOOKUP").trim();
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

export default function VerifyCertificatePage({ params }: VerifyPageProps) {
  return <VerifyCertificateClient code={params.code} />;
}
