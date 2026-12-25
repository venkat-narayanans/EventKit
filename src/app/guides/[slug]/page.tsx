import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Breadcrumbs } from "@/components/Breadcrumbs";
import { GuideBlocks } from "@/components/guides/GuideBlocks";
import { GuideShell } from "@/components/guides/GuideShell";
import { JsonLd } from "@/components/JsonLd";
import { GUIDES, findGuide } from "@/lib/guides";
import { SITE_NAME, buildArticleSchema, buildFaqSchema } from "@/lib/seo";

interface GuidePageProps {
  params: Promise<{ slug: string }>;
}

export const dynamicParams = false;
export const generateStaticParams = () => GUIDES.map(({ slug }) => ({ slug }));

export async function generateMetadata({ params }: GuidePageProps): Promise<Metadata> {
  const guide = findGuide((await params).slug);
  if (!guide) return {};
  const url = `/guides/${guide.slug}`;
  return {
    title: guide.title,
    description: guide.description,
    alternates: { canonical: url },
    openGraph: { type: "article", siteName: SITE_NAME, images: "/opengraph-image", title: guide.title, description: guide.description, url },
    twitter: { card: "summary_large_image", images: "/twitter-image", title: guide.title, description: guide.description },
  };
}

export default async function GuidePage({ params }: GuidePageProps) {
  const guide = findGuide((await params).slug);
  if (!guide) notFound();

  return (
    <GuideShell
      heading={guide.heading}
      answer={guide.answer}
      trail={
        <Breadcrumbs
          className="!text-slate-900 print:hidden"
          items={[
            { label: "Home", href: "/" },
            { label: "Guides", href: "/guides" },
            { label: guide.name, href: `/guides/${guide.slug}` },
          ]}
        />
      }
    >
      <JsonLd data={buildArticleSchema(guide)} />
      <JsonLd data={buildFaqSchema(guide.faq)} />
      <GuideBlocks blocks={guide.blocks} />

      <section className="mb-14 border-t border-slate-900 pt-8 sm:mb-20">
        <h2 className="text-2xl font-bold leading-tight sm:text-3xl">Common questions</h2>
        <dl className="mt-6 max-w-[65ch] space-y-7 text-lg">
          {guide.faq.map(({ q, a }) => (
            <div key={q}>
              <dt className="font-semibold">{q}</dt>
              <dd className="mt-1.5 text-slate-700">{a}</dd>
            </div>
          ))}
        </dl>
      </section>

      <nav aria-label="Other guides" className="print:hidden">
        <h2 className="text-xl font-bold">Other guides</h2>
        <ul className="mt-4 grid gap-x-10 gap-y-3 text-lg sm:grid-cols-2">
          {GUIDES.filter((g) => g.slug !== guide.slug).map((g) => (
            <li key={g.slug}>
              <Link href={`/guides/${g.slug}`} className="text-blue-600 underline underline-offset-4 hover:no-underline">
                {g.name}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
    </GuideShell>
  );
}
