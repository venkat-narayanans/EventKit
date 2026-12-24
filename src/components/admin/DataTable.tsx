"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Download, Search } from "lucide-react";
import { btn, Empty, field, PageHeader } from "@/components/organizer/ui";
import { Notice } from "@/components/portal/ui";
import type { TablePage } from "@/lib/admin/table";
import { ConfirmDialog, fromOffer, type RiskyAction } from "./ConfirmDialog";
import { AdminFigures } from "./Figures";
import { Rows } from "./Rows";
import { callAdmin, downloadCsv } from "./useAdmin";

/** Search, filters, sorting and pages live in the address, so a view can be shared and the back button works. */
export const DataTable: React.FC<{ name: string; onSignedOut: () => void; children?: React.ReactNode }> = ({ name, onSignedOut, children }) => {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const query = params.toString();
  const [table, setTable] = useState<TablePage | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [saved, setSaved] = useState<string | null>(null);
  const [action, setAction] = useState<RiskyAction | null>(null);
  const [search, setSearch] = useState(params.get("q") || "");
  const latest = useRef(0);

  const load = useCallback(async () => {
    const turn = ++latest.current;
    setIsLoading(true);
    const res = await callAdmin<{ table: TablePage }>(`table?name=${encodeURIComponent(name)}&${query}`);
    // An answer to an older question must not replace a newer one.
    if (turn !== latest.current) return;
    setIsLoading(false);
    if (res.ok) {
      setTable(res.table);
      setError(null);
    } else if (res.code === "signed_out" || res.code === "second_step") onSignedOut();
    else setError(res.error);
  }, [name, query, onSignedOut]);
  useEffect(() => {
    void load();
  }, [load]);

  const change = useCallback(
    (changes: Record<string, string>) => {
      const next = new URLSearchParams(query);
      for (const [key, value] of Object.entries({ page: "", ...changes })) {
        if (value) next.set(key, value);
        else next.delete(key);
      }
      router.replace(`${pathname}${next.size ? `?${next}` : ""}`, { scroll: false });
    },
    [pathname, query, router]
  );
  useEffect(() => {
    if (search.trim() === (params.get("q") || "")) return;
    const timer = setTimeout(() => change({ q: search.trim() }), 300);
    return () => clearTimeout(timer);
  }, [search, params, change]);

  const pages = table ? Math.max(1, Math.ceil(table.total / table.size)) : 1;
  const isFiltered = Boolean(params.get("q")) || Array.from(params.keys()).some((k) => k.startsWith("f."));

  return (
    <div className="space-y-5">
      <PageHeader title={table?.title || "Loading"} text={table?.text}>
        {table?.canExport && (
          <button
            type="button"
            className={btn.secondary}
            disabled={table.total === 0}
            onClick={() =>
              setAction({
                title: `Export ${table.total.toLocaleString("en-IN")} lines?`,
                text: "You get a CSV file with everything that matches your search and filters. It can hold personal details, so keep it safe. The export is written to the audit log.",
                button: "Export",
                done: "The file is downloaded.",
                path: "",
                body: {},
                run: () => downloadCsv(name, query),
              })
            }
          >
            <Download className="h-4 w-4" aria-hidden="true" />
            Export CSV
          </button>
        )}
      </PageHeader>
      {children}
      {saved && <Notice tone="good">{saved}</Notice>}
      {table?.figures && <AdminFigures items={table.figures} />}

      <section className="ws-panel overflow-hidden" aria-busy={isLoading}>
        <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 p-3 sm:p-4">
          <label className="relative min-w-0 flex-[1_1_14rem]">
            <span className="sr-only">Search</span>
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" aria-hidden="true" />
            <input type="search" placeholder="Search" value={search} maxLength={100} onChange={(e) => setSearch(e.target.value)} className={`${field} !pl-9`} />
          </label>
          {table?.filters.map((f) => (
            <label key={f.key} className="min-w-0 flex-[1_1_9rem] sm:max-w-[13rem]">
              <span className="sr-only">{f.label}</span>
              <select value={params.get(`f.${f.key}`) || ""} onChange={(e) => change({ [`f.${f.key}`]: e.target.value })} className={field}>
                <option value="">{f.label}: all</option>
                {f.options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
            </label>
          ))}
          {isFiltered && (
            <button type="button" className={btn.quiet} onClick={() => { setSearch(""); router.replace(pathname, { scroll: false }); }}>
              Clear
            </button>
          )}
        </div>
        {error ? (
          <div className="space-y-3 p-5">
            <Notice tone="bad">{error}</Notice>
            <button type="button" onClick={() => void load()} className={btn.secondary}>Try again</button>
          </div>
        ) : !table ? (
          <div role="status" className="space-y-3 p-5">
            <span className="sr-only">Loading</span>
            {[0, 1, 2, 3].map((i) => <div key={i} className="h-5 animate-pulse rounded bg-slate-100" />)}
          </div>
        ) : table.rows.length === 0 ? (
          <Empty title={isFiltered ? "Nothing matches" : "Nothing here yet"} text={isFiltered ? "Try other words or clear the filters." : "Records show up here as soon as there are some."} />
        ) : (
          <Rows
            label={table.title}
            columns={table.columns}
            rows={table.rows}
            sort={{
              key: table.sort,
              down: table.down,
              onChange: (key) => change({ sort: key, dir: key === table.sort && table.down ? "up" : "down" }),
            }}
            onAction={(offer) => {
              setSaved(null);
              setAction(fromOffer(offer));
            }}
          />
        )}
        {table && table.total > 0 && !error && (
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 px-5 py-3 text-sm text-slate-600">
            <p role="status">
              {((table.page - 1) * table.size + 1).toLocaleString("en-IN")} to {Math.min(table.total, table.page * table.size).toLocaleString("en-IN")} of {table.total.toLocaleString("en-IN")}
            </p>
            {pages > 1 && (
              <div className="flex gap-2">
                <button type="button" disabled={table.page <= 1} onClick={() => change({ page: String(table.page - 1) })} className={btn.secondary}>Back</button>
                <button type="button" disabled={table.page >= pages} onClick={() => change({ page: String(table.page + 1) })} className={btn.secondary}>Next</button>
              </div>
            )}
          </div>
        )}
      </section>
      {action && (
        <ConfirmDialog
          action={action}
          onClose={() => setAction(null)}
          onDone={(message) => {
            setAction(null);
            setSaved(message);
            void load();
          }}
        />
      )}
    </div>
  );
};
