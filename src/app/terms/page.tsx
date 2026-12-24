import { FestraWordmark } from "@/components/FestraMark";
import type { Metadata } from "next";
import Link from "next/link";
import { Breadcrumbs } from "@/components/Breadcrumbs";

export const metadata: Metadata = {
  title: "Terms of Service",
  description:
    "Terms of Service governing institutional licenses, organizer event tracks, certificate issuance, and fair judging on Feriapass.",
  alternates: {
    canonical: "/terms",
  },
};

export default function TermsPage() {
  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <header className="border-b border-slate-200 bg-white/80 sticky top-0 z-30">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between">
          <Link href="/" className="flex items-center gap-2.5">
            <FestraWordmark />
          </Link>
          <div className="flex items-center gap-4 text-xs font-semibold text-slate-600">
            <Link href="/privacy" className="hover:text-blue-600 transition">
              Privacy
            </Link>
            <Link href="/contact" className="hover:text-blue-600 transition">
              Contact
            </Link>
          </div>
        </div>
      </header>

      <main className="max-w-4xl mx-auto px-4 sm:px-6 py-10 space-y-6">
        <Breadcrumbs
          items={[
            { label: "Home", href: "/" },
            { label: "Terms of Service", href: "/terms" },
          ]}
        />

        <article className="rounded-3xl border border-slate-200 bg-white p-6 sm:p-10 shadow-sm space-y-6 text-sm text-slate-700 leading-relaxed">
          <div className="border-b border-slate-100 pb-5 space-y-2">
            <h1 className="font-extrabold tracking-tight text-3xl sm:text-4xl text-blue-950">
              Terms of Service
            </h1>
            <p className="text-xs text-slate-500">Last updated: November 30, 2026</p>
          </div>

          <section className="space-y-2">
            <h2 className="text-base font-bold text-slate-900">1. Institutional &amp; Organizer Access</h2>
            <p className="text-xs sm:text-sm text-slate-600">
              Verified college organizers and student committees may create event tracks, manage participant rosters, collect GitHub project submissions, and issue verified credentials inside their authorized campus workspace.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-base font-bold text-slate-900">2. Authentic Content &amp; Credentials</h2>
            <p className="text-xs sm:text-sm text-slate-600">
              Organizers are responsible for uploading authorized college logos, faculty signatures, and accurate participant lists before issuing verifiable credentials or NAAC IQAC dossiers.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-base font-bold text-slate-900">3. Support &amp; Inquiries</h2>
            <p className="text-xs sm:text-sm text-slate-600">
              Need help with institutional billing or custom deployment? Reach out via our{" "}
              <Link href="/contact" className="text-blue-600 font-semibold hover:underline">
                Contact Page
              </Link>{" "}
              or read our{" "}
              <Link href="/privacy" className="text-blue-600 font-semibold hover:underline">
                Privacy Policy
              </Link>
              .
            </p>
          </section>
        </article>
      </main>
    </div>
  );
}
