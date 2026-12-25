import React from "react";
import Link from "next/link";
import { FestraWordmark } from "@/components/FestraMark";

/** The landing page's colours and type, without its animations. Renders on the server. */
export const GuideShell: React.FC<{ heading: string; answer: string; trail: React.ReactNode; children: React.ReactNode }> = ({
  heading,
  answer,
  trail,
  children,
}) => (
  <div className="landing min-h-screen bg-white text-slate-900">
    <div className="bg-amber-400 print:bg-white">
      <header className="mx-auto flex h-[72px] max-w-5xl items-center justify-between gap-4 px-4 sm:px-8">
        <Link href="/" aria-label="Feztra home">
          <FestraWordmark />
        </Link>
        <nav aria-label="Main" className="flex items-center gap-1 text-base print:hidden sm:gap-2">
          <Link href="/guides" className="rounded-md px-3 py-2 hover:bg-amber-300">
            Guides
          </Link>
          <Link
            href="/#auth"
            className="inline-flex h-11 items-center rounded-md bg-slate-900 px-4 font-semibold text-white hover:bg-slate-700"
          >
            Set up an event
          </Link>
        </nav>
      </header>
      <div className="mx-auto max-w-5xl px-4 pb-14 pt-6 sm:px-8 sm:pb-20 sm:pt-10">
        {trail}
        <h1 className="type-display mt-6 max-w-[18ch] text-[clamp(2.5rem,6vw,4.75rem)]">{heading}</h1>
        <p className="mt-6 max-w-[60ch] text-lg leading-relaxed sm:text-xl">{answer}</p>
      </div>
    </div>
    <main className="mx-auto max-w-5xl px-4 py-14 sm:px-8 sm:py-20">{children}</main>
    <footer className="bg-blue-900 text-blue-100 print:hidden">
      <ul className="mx-auto flex max-w-5xl flex-wrap gap-x-6 gap-y-3 px-4 py-10 text-base sm:px-8">
        <li><Link href="/" className="hover:text-white hover:underline">Feztra home</Link></li>
        <li><Link href="/guides" className="hover:text-white hover:underline">Guides</Link></li>
        <li><Link href="/verify/LOOKUP" className="hover:text-white hover:underline">Verify a certificate</Link></li>
        <li><Link href="/contact" className="hover:text-white hover:underline">Contact</Link></li>
        <li><Link href="/privacy" className="hover:text-white hover:underline">Privacy</Link></li>
        <li><Link href="/terms" className="hover:text-white hover:underline">Terms</Link></li>
      </ul>
    </footer>
  </div>
);
