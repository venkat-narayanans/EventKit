"use client";

import React from "react";
import Link from "next/link";
import type { Figure } from "@/lib/admin/table";
import { rupees } from "./cells";

/** Numbers side by side. One with a link opens the records behind it. */
export const AdminFigures: React.FC<{ items: Figure[] }> = ({ items }) => (
  <dl className="grid grid-cols-2 gap-3 lg:grid-cols-3 xl:grid-cols-[repeat(auto-fit,minmax(10.5rem,1fr))]">
    {items.map((item) => (
      <div key={item.label} className={`ws-panel relative min-w-0 px-4 py-3.5 ${item.href ? "transition-colors hover:bg-slate-50" : ""}`}>
        <dt className="text-sm text-slate-600">
          {item.href ? (
            <Link href={item.href} className="after:absolute after:inset-0 after:rounded-2xl">
              {item.label}
            </Link>
          ) : (
            item.label
          )}
        </dt>
        <dd className="mt-0.5 text-2xl font-semibold tabular-nums tracking-[-0.02em] [overflow-wrap:anywhere]">
          {item.kind === "money" ? rupees(item.value) : item.value.toLocaleString("en-IN")}
        </dd>
      </div>
    ))}
  </dl>
);
