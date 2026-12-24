"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { btn } from "@/components/organizer/ui";
import { Notice } from "@/components/portal/ui";
import type { RecordPage } from "@/lib/admin/records";
import { rupees, when } from "./cells";
import { callAdmin } from "./useAdmin";

/** A plain page to print or save as a PDF. */
export const ReceiptView: React.FC<{ id: string }> = ({ id }) => {
  const [record, setRecord] = useState<RecordPage | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    void callAdmin<{ record: RecordPage }>(`record?area=payments&id=${encodeURIComponent(id)}`).then((res) =>
      res.ok ? setRecord(res.record) : setError(res.error)
    );
  }, [id]);
  if (error) return <Notice tone="bad">{error}</Notice>;
  if (!record) return <p role="status" className="text-sm text-slate-600">Loading</p>;
  const figure = (label: string) => record.figures?.find((f) => f.label === label)?.value || 0;
  const paidAt = record.lists[0].rows.filter((r) => /paid|confirmed/i.test(String(r.cells.what))).pop()?.cells.at;
  return (
    <div className="mx-auto max-w-xl space-y-5">
      <div className="flex gap-2 print:hidden">
        <button type="button" onClick={() => window.print()} className={btn.primary}>Print or save as PDF</button>
        <Link href={`/admin/payments/${encodeURIComponent(id)}`} className={btn.quiet}>Back</Link>
      </div>
      <article className="ws-panel p-8 print:shadow-none">
        <h1 className="text-xl font-semibold">Receipt for an entry fee</h1>
        <dl className="mt-6 divide-y divide-slate-200 text-sm">
          {[
            ...record.facts.filter((f) => ["Squad", "Person", "Event", "Way of paying", "Payment number", "Paid to"].includes(f.label)).map((f) => [f.label, f.value]),
            ...(paidAt ? [["Date", when(String(paidAt))]] : []),
            ["Paid", rupees(figure("Paid"))],
            ...(figure("Refunded") ? [["Refunded", rupees(figure("Refunded"))]] : []),
          ].map(([label, value]) => (
            <div key={label} className="flex justify-between gap-6 py-3">
              <dt className="text-slate-600">{label}</dt>
              <dd className="text-right font-medium [overflow-wrap:anywhere]">{value}</dd>
            </div>
          ))}
        </dl>
        <p className="mt-6 text-xs text-slate-600">The money was paid to the organiser of the event. This is not a tax invoice.</p>
      </article>
    </div>
  );
};
