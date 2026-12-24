import { FestraWordmark } from "@/components/FestraMark";
import type { Metadata } from "next";
import Link from "next/link";
import { Breadcrumbs } from "@/components/Breadcrumbs";

export const metadata: Metadata = {
  title: "Privacy Policy",
  description:
    "What FESTRA saves about students and organisers, who can see it, and how to download or delete it.",
  alternates: {
    canonical: "/privacy",
  },
};

export default function PrivacyPolicyPage() {
  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <header className="border-b border-slate-200 bg-white/80 sticky top-0 z-30">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between">
          <Link href="/" className="flex items-center gap-2.5">
            <FestraWordmark />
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
            <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">
              Privacy Policy
            </h1>
            <p className="text-xs text-slate-500">Last updated: December 24, 2026</p>
          </div>

          <section className="space-y-2">
            <h2 className="text-lg font-semibold text-slate-900">1. What we save</h2>
            <p>For students: name, email, college, the squad, answers to the organiser&apos;s questions, projects and files that were handed in, attendance and certificates. For organisers: name, college, email, events and the UPI ID or bank account that receives fees. For everyone who signs in: the address and type of the device, so that you can see and end your logins.</p>
          </section>

          <section className="space-y-2">
            <h2 className="text-lg font-semibold text-slate-900">2. Payments</h2>
            <p>You pay the organiser directly from your own UPI app. We save the amount and the 12-digit reference. We never see or save card numbers, UPI PINs or passwords of your bank.</p>
          </section>

          <section className="space-y-2">
            <h2 className="text-lg font-semibold text-slate-900">3. Who can see it</h2>
            <p>The organiser of an event sees the squads of that event. Other organisers and students do not. People who run this site can look at records to help you, and what they change is written to a log that nobody can edit.</p>
          </section>

          <section className="space-y-2">
            <h2 className="text-lg font-semibold text-slate-900">4. Certificates</h2>
            <p>Anyone with a certificate number can check it. The check page shows the name, event, role, date and whether the certificate is still valid. It never shows an email or phone number.</p>
          </section>

          <section className="space-y-2">
            <h2 className="text-lg font-semibold text-slate-900">5. If you are under 18</h2>
            <p>Ask a parent or guardian before you register, and give only what the form asks for. A parent can write to us to see or delete what we have.</p>
          </section>

          <section className="space-y-2">
            <h2 className="text-lg font-semibold text-slate-900">6. On your device</h2>
            <p>Organisers&apos; phones keep a copy of the squad list, so that the gate works without internet. Logging out removes it.</p>
          </section>

          <section className="space-y-2">
            <h2 className="text-lg font-semibold text-slate-900">7. How we protect it</h2>
            <p>Passwords and login keys are saved only as one-way codes. Files that squads hand in are private and open through links that stop working after two minutes. Backups are kept for 14 days.</p>
          </section>

          <section className="space-y-2">
            <h2 className="text-lg font-semibold text-slate-900">8. Download or delete your data</h2>
            <p>
              Open Account, then choose Download my data or Delete my account. A deleted account disappears from the backups
              after 14 days. Payment records of a squad stay with the organiser without your name. For anything else,{" "}
              <Link href="/contact" className="font-semibold text-blue-700 hover:underline">write to us</Link>.
            </p>
          </section>
        </article>
      </main>
    </div>
  );
}
