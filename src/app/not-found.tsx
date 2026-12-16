import type { Metadata } from "next";
import Link from "next/link";
import { Breadcrumbs } from "@/components/Breadcrumbs";
import { ArrowLeft, Search, ShieldQuestion } from "lucide-react";

export const metadata: Metadata = {
  title: "Page Not Found",
  description: "The requested FESTRA page could not be located. Return to home or explore campus event features.",
  robots: { index: false, follow: true },
};

export default function NotFoundPage() {
  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col">
      <header className="border-b border-slate-200 bg-white/80 backdrop-blur-xl">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between">
          <Link href="/" className="flex items-center gap-2.5">
            <div className="h-8 w-8 rounded-[10px] bg-gradient-to-b from-blue-500 to-blue-600 flex items-center justify-center text-white font-extrabold tracking-tight text-lg shadow-sm">
              F
            </div>
            <span className="font-extrabold tracking-tight text-2xl tracking-wide text-slate-900 uppercase">
              FESTRA<span className="text-blue-600">.</span>
            </span>
          </Link>
          <div className="flex items-center gap-3 text-xs font-semibold">
            <Link href="/#features" className="text-slate-600 hover:text-blue-600 transition">
              Features
            </Link>
            <Link href="/contact" className="text-slate-600 hover:text-blue-600 transition">
              Contact
            </Link>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-3xl mx-auto px-4 sm:px-6 py-14 flex flex-col items-center justify-center text-center space-y-6">
        <Breadcrumbs
          items={[
            { label: "Home", href: "/" },
            { label: "404 Not Found", href: "/404" },
          ]}
        />

        <div className="rounded-3xl border border-blue-100 bg-white p-8 sm:p-12 shadow-sm space-y-5 w-full">
          <div className="mx-auto h-14 w-14 rounded-2xl bg-blue-50 border border-blue-100 flex items-center justify-center text-blue-600">
            <ShieldQuestion className="h-7 w-7" />
          </div>
          <div className="text-xs font-bold uppercase tracking-widest text-blue-600">
            Error 404
          </div>
          <h1 className="font-extrabold tracking-tight text-3xl sm:text-5xl text-blue-950 uppercase tracking-wide">
            Page Not Found
          </h1>
          <p className="text-xs sm:text-sm text-slate-600 max-w-md mx-auto leading-relaxed">
            The link you followed may be outdated or mistyped. Return to FESTRA&apos;s home page, check a certificate code, or reach our support team.
          </p>

          <div className="pt-2 flex flex-wrap items-center justify-center gap-3">
            <Link
              href="/"
              className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-5 py-2.5 text-xs font-bold text-white hover:bg-blue-700 transition shadow-sm"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>Back to FESTRA Home</span>
            </Link>
            <Link
              href="/verify/LOOKUP"
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs font-bold text-slate-700 hover:bg-slate-50 transition"
            >
              <Search className="h-3.5 w-3.5 text-blue-600" />
              <span>Verify a Certificate</span>
            </Link>
            <Link
              href="/contact"
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs font-bold text-slate-700 hover:bg-slate-50 transition"
            >
              <span>Contact Support</span>
            </Link>
          </div>
        </div>
      </main>
    </div>
  );
}
