import type { Metadata } from "next";
import Link from "next/link";
import { Breadcrumbs } from "@/components/Breadcrumbs";
import { ShieldCheck } from "lucide-react";

export const metadata: Metadata = {
  title: "Privacy Policy",
  description:
    "How FESTRA collects, encrypts, stores locally via IndexedDB, and protects organizer, judge, and student participant data.",
  alternates: {
    canonical: "/privacy",
  },
};

export default function PrivacyPolicyPage() {
  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <header className="border-b border-slate-200 bg-white/80 backdrop-blur-xl sticky top-0 z-30">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between">
          <Link href="/" className="flex items-center gap-2.5">
            <div className="h-8 w-8 rounded-[10px] bg-gradient-to-b from-blue-500 to-blue-600 flex items-center justify-center text-white font-fortnite text-lg shadow-sm">
              F
            </div>
            <span className="font-fortnite text-2xl tracking-wide text-slate-900 uppercase">
              FESTRA<span className="text-blue-600">.</span>
            </span>
          </Link>
          <div className="flex items-center gap-4 text-xs font-semibold text-slate-600">
            <Link href="/terms" className="hover:text-blue-600 transition">
              Terms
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
            { label: "Privacy Policy", href: "/privacy" },
          ]}
        />

        <article className="rounded-3xl border border-slate-200 bg-white p-6 sm:p-10 shadow-sm space-y-6 text-sm text-slate-700 leading-relaxed">
          <div className="border-b border-slate-100 pb-5 space-y-2">
            <div className="inline-flex items-center gap-1.5 rounded-full bg-blue-50 border border-blue-200 px-3 py-0.5 text-[11px] font-bold text-blue-700">
              <ShieldCheck className="h-3.5 w-3.5" />
              <span>DATA GOVERNANCE &amp; NAAC COMPLIANCE</span>
            </div>
            <h1 className="font-fortnite text-3xl sm:text-4xl text-blue-950 uppercase tracking-wide">
              Privacy Policy
            </h1>
            <p className="text-xs text-slate-500">Last updated: November 30, 2026</p>
          </div>

          <section className="space-y-2">
            <h2 className="text-base font-bold text-slate-900">1. Data We Collect</h2>
            <p className="text-xs sm:text-sm text-slate-600">
              FESTRA collects only the minimum operational information required to run college hackathons, technical symposiums, and accreditation audits: organizer institution details, participant names, institutional emails, squad rosters, submission repository links, judging rubrics, and issued certificate metadata.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-base font-bold text-slate-900">2. Local-First Device Storage</h2>
            <p className="text-xs sm:text-sm text-slate-600">
              To minimize bandwidth usage and support offline gate scanning in auditoriums, compressed certificate artwork and working event rosters may be stored locally on your browser using IndexedDB. Organizers retain full ownership of exported CSVs, QR rosters, and IQAC PDF dossiers.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-base font-bold text-slate-900">3. Payments &amp; Security</h2>
            <p className="text-xs sm:text-sm text-slate-600">
              Plan payments and entry fee checkouts are processed through PCI-DSS compliant payment partners (such as Razorpay). FESTRA never stores raw credit card numbers or banking PINs on its servers. Ticket QR codes use cryptographic signatures to verify gate entry without exposing private contact details.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-base font-bold text-slate-900">4. Public Certificate Verification</h2>
            <p className="text-xs sm:text-sm text-slate-600">
              Only the recipient name, award role, team name, project title, issue date, and verification hash associated with an issued certificate code are displayed on public <code>/verify/[code]</code> lookup pages. Private emails and phone details are never exposed publicly.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-base font-bold text-slate-900">5. Contact &amp; Data Deletion Requests</h2>
            <p className="text-xs sm:text-sm text-slate-600">
              Institutions or students requesting export or deletion of event data can submit a request anytime via our{" "}
              <Link href="/contact" className="text-blue-600 font-semibold hover:underline">
                Contact Form
              </Link>{" "}
              or review our{" "}
              <Link href="/terms" className="text-blue-600 font-semibold hover:underline">
                Terms of Service
              </Link>
              .
            </p>
          </section>
        </article>
      </main>
    </div>
  );
}
