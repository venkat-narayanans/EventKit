"use client";

import React from "react";
import Link from "next/link";
import { ArrowDown, ArrowUp } from "lucide-react";
import type { Column, OfferedAction, Row } from "@/lib/admin/table";
import { isRight, showCell } from "./cells";

interface RowsProps {
  label: string;
  columns: Column[];
  rows: Row[];
  sort?: { key: string; down: boolean; onChange: (key: string) => void };
  onAction?: (offer: OfferedAction) => void;
}

/** One table. On a phone the less important columns are left out, and each line opens the full record. */
export const Rows: React.FC<RowsProps> = ({ label, columns, rows, sort, onAction }) => {
  const hasActions = Boolean(onAction) && rows.some((r) => r.actions?.length);
  return (
    <div className="overflow-x-auto" tabIndex={0} role="region" aria-label={label}>
      <table className="w-full text-left text-sm">
        <thead>
          <tr className="border-b border-slate-200 text-slate-600">
            {columns.map((c) => {
              const isSorted = sort?.key === c.key;
              return (
                <th
                  key={c.key}
                  scope="col"
                  aria-sort={isSorted ? (sort!.down ? "descending" : "ascending") : undefined}
                  className={`px-4 py-2.5 font-medium first:pl-5 ${isRight(c.kind) ? "text-right" : ""} ${c.isExtra ? "hidden lg:table-cell" : ""}`}
                >
                  {sort && c.sortable !== false ? (
                    <button type="button" onClick={() => sort.onChange(c.key)} className="inline-flex min-h-8 items-center gap-1 rounded hover:text-slate-900">
                      {c.label}
                      {isSorted && (sort.down ? <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" /> : <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />)}
                    </button>
                  ) : (
                    c.label
                  )}
                </th>
              );
            })}
            {hasActions && <th scope="col" className="px-4 py-2.5"><span className="sr-only">What you can do</span></th>}
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {rows.map((row) => (
            <tr key={row.id} className="align-top hover:bg-slate-50">
              {columns.map((c, i) => {
                const shown = showCell(row.cells[c.key], c.kind, row.tones?.[c.key]);
                return (
                  <td
                    key={c.key}
                    className={`px-4 py-3 first:pl-5 [overflow-wrap:anywhere] ${isRight(c.kind) ? "text-right tabular-nums" : ""} ${
                      c.kind === "date" ? "whitespace-nowrap tabular-nums" : ""
                    } ${c.isExtra ? "hidden lg:table-cell" : ""}`}
                  >
                    {i === 0 && row.href ? (
                      <Link href={row.href} className="font-semibold text-slate-900 underline decoration-slate-300 underline-offset-4 hover:decoration-slate-900">
                        {shown}
                      </Link>
                    ) : (
                      shown
                    )}
                  </td>
                );
              })}
              {hasActions && (
                <td className="px-4 py-2 text-right">
                  <div className="flex flex-wrap justify-end gap-1.5">
                    {row.actions?.map((a) => (
                      <button
                        key={a.label}
                        type="button"
                        onClick={() => onAction!(a)}
                        className="ws-press min-h-9 whitespace-nowrap rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold hover:bg-slate-50"
                      >
                        {a.label}
                      </button>
                    ))}
                  </div>
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
};
