import type { Metadata } from "next";
import Link from "next/link";
import { Breadcrumbs } from "@/components/Breadcrumbs";
import { GuideShell } from "@/components/guides/GuideShell";
import { GUIDES } from "@/lib/guides";
import { SITE_NAME } from "@/lib/seo";

const title = "Guides for college fest organisers";
const description =
  "Checklists and how-to guides for college fests and hackathons: planning, QR check-in, judging, certificates and the NAAC event report.";

export const metadata: Metadata = {
  title,
  description,
  alternates: { canonical: "/guides" },
  openGraph: { type: "website", siteName: SITE_NAME, images: "/opengraph-image", title, description, url: "/guides" },
  twitter: { card: "summary_large_image", images: "/twitter-image", title, description },
};

export default function GuidesPage() {
  return (
    <GuideShell
      heading="Guides for fest organisers"
      answer="Checklists and working methods for running a college fest or hackathon. They are free to use, with or without Feztra."
      trail={
        <Breadcrumbs
          className="!text-slate-900"
          items={[
            { label: "Home", href: "/" },
            { label: "Guides", href: "/guides" },
          ]}
        />
      }
    >
      <ul className="border-t border-slate-900">
        {GUIDES.map((g) => (
          <li key={g.slug} className="border-b border-slate-300 py-6">
            <h2 className="text-2xl font-bold">
              <Link href={`/guides/${g.slug}`} className="text-blue-600 hover:underline">{g.name}</Link>
            </h2>
            <p className="mt-2 max-w-[65ch] text-lg text-slate-700">{g.description}</p>
          </li>
        ))}
      </ul>
    </GuideShell>
  );
}
