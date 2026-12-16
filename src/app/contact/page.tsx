import type { Metadata } from "next";
import Link from "next/link";
import { Breadcrumbs } from "@/components/Breadcrumbs";
import { ContactFormClient } from "@/components/ContactFormClient";
import { Mail, ShieldCheck, Building2 } from "lucide-react";

export const metadata: Metadata = {
  title: "Contact Us",
  description:
    "Contact the FESTRA team for institutional university licenses, hackathon onboarding, NAAC dossier questions, or technical support.",
  alternates: {
    canonical: "/contact",
  },
};

export default function ContactPage() {
  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <header className="border-b border-slate-200 bg-white/80 backdrop-blur-xl sticky top-0 z-30">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between">
          <Link href="/" className="flex items-center gap-2.5">
            <div className="h-8 w-8 rounded-[10px] bg-gradient-to-b from-blue-500 to-blue-600 flex items-center justify-center text-white font-extrabold tracking-tight text-lg shadow-sm">
              F
            </div>
            <span className="font-extrabold tracking-tight text-2xl tracking-wide text-slate-900 uppercase">
              FESTRA<span className="text-blue-600">.</span>
            </span>
          </Link>
          <div className="flex items-center gap-4 text-xs font-semibold text-slate-600">
            <Link href="/#features" className="hover:text-blue-600 transition">
              Features
            </Link>
            <Link href="/privacy" className="hover:text-blue-600 transition">
              Privacy
            </Link>
            <Link
              href="/#auth"
              className="rounded-full bg-blue-600 px-3.5 py-1.5 text-white hover:bg-blue-700 transition"
            >
              Create Account
            </Link>
          </div>
        </div>
      </header>

      <main className="max-w-5xl mx-auto px-4 sm:px-6 py-10 space-y-8">
        <Breadcrumbs
          items={[
            { label: "Home", href: "/" },
            { label: "Contact Us", href: "/contact" },
          ]}
        />

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          <div className="lg:col-span-5 space-y-5">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-blue-50 border border-blue-200 px-3 py-1 text-[11px] font-bold text-blue-700">
              <Mail className="h-3.5 w-3.5" />
              <span>INSTITUTIONAL SUPPORT</span>
            </span>
            <h1 className="font-extrabold tracking-tight text-3xl sm:text-5xl text-blue-950 uppercase tracking-wide leading-none">
              Contact Our Team
            </h1>
            <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
              Planning a multi-track technical symposium, university-wide hackathon, or need custom NAAC IQAC formatting? Send us a message directly below.
            </p>

            <div className="space-y-3 pt-2 text-xs">
              <div className="rounded-2xl border border-slate-200 bg-white p-4 flex items-start gap-3">
                <Building2 className="h-5 w-5 text-blue-600 shrink-0 mt-0.5" />
                <div>
                  <div className="font-bold text-slate-900">Campus Onboarding</div>
                  <div className="text-slate-500 mt-0.5">
                    Workspace setup for universities, IEEE student chapters, and technical councils.
                  </div>
                </div>
              </div>
              <div className="rounded-2xl border border-slate-200 bg-white p-4 flex items-start gap-3">
                <ShieldCheck className="h-5 w-5 text-emerald-600 shrink-0 mt-0.5" />
                <div>
                  <div className="font-bold text-slate-900">Fest-Day Priority Help</div>
                  <div className="text-slate-500 mt-0.5">
                    Guidance on offline QR gate scanning, bulk certificate dispatch, and Z-score judging.
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div className="lg:col-span-7 rounded-3xl border border-blue-100 bg-white p-6 sm:p-8 shadow-sm">
            <ContactFormClient />
          </div>
        </div>
      </main>
    </div>
  );
}
