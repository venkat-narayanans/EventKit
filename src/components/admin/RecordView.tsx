"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { btn, PageHeader } from "@/components/organizer/ui";
import { Notice } from "@/components/portal/ui";
import type { Fact, RecordPage } from "@/lib/admin/records";
import { Pill, when } from "./cells";
import { ConfirmDialog, fromOffer, type RiskyAction } from "./ConfirmDialog";
import { AdminFigures } from "./Figures";
import { Rows } from "./Rows";
import { callAdmin } from "./useAdmin";

const link = "font-semibold text-blue-700 underline underline-offset-4 [overflow-wrap:anywhere]";
const FactValue: React.FC<{ fact: Fact }> = ({ fact }) => {
  if (fact.kind === "date") return <>{when(fact.value)}</>;
  if (fact.kind === "long") return <span className="whitespace-pre-wrap">{fact.value}</span>;
  if (fact.kind !== "link" || !fact.href) return <>{fact.value}</>;
  if (fact.href.startsWith("/admin/")) return <Link href={fact.href} className={link}>{fact.value}</Link>;
  // Links that squads typed open on their own, without knowing where the click came from.
  const isSafe = fact.href.startsWith("/") || /^https?:\/\//i.test(fact.href);
  return isSafe ? <a href={fact.href} target="_blank" rel="noopener noreferrer nofollow" className={link}>{fact.value}</a> : <>{fact.value}</>;
};

/** Everything about one record on one page, and what may be done with it. */
export const RecordView: React.FC<{ area: string; id: string; onSignedOut: () => void }> = ({ area, id, onSignedOut }) => {
  const [record, setRecord] = useState<RecordPage | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [action, setAction] = useState<RiskyAction | null>(null);
  const [note, setNote] = useState("");
  const [noteError, setNoteError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const res = await callAdmin<{ record: RecordPage }>(`record?area=${encodeURIComponent(area)}&id=${encodeURIComponent(id)}`);
    if (res.ok) {
      setRecord(res.record);
      setError(null);
    } else if (res.code === "signed_out" || res.code === "second_step") onSignedOut();
    else setError(res.error);
  }, [area, id, onSignedOut]);
  useEffect(() => {
    void load();
  }, [load]);

  if (error) {
    return (
      <div className="space-y-4">
        <Notice tone="bad">{error}</Notice>
        <div className="flex gap-2">
          <button type="button" onClick={() => void load()} className={btn.secondary}>Try again</button>
          <Link href={`/admin/${area}`} className={btn.quiet}>Back to the list</Link>
        </div>
      </div>
    );
  }
  if (!record) return <p role="status" className="text-sm text-slate-600">Loading</p>;

  const facts = record.facts.filter((f) => f.kind !== "long");
  const texts = record.facts.filter((f) => f.kind === "long");
  return (
    <div className="space-y-5">
      <Link href={record.back.href} className="inline-flex items-center gap-1.5 text-sm font-semibold text-slate-700 hover:text-slate-900">
        <ArrowLeft className="h-4 w-4" aria-hidden="true" />
        {record.back.label}
      </Link>
      <PageHeader title={record.title} text={record.text}>
        {record.state && <Pill tone={record.state.tone}>{record.state.label}</Pill>}
      </PageHeader>
      {saved && <Notice tone="good">{saved}</Notice>}
      {record.actions.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {record.actions.map((a) => (
            <button key={a.label} type="button" className={btn.secondary} onClick={() => { setSaved(null); setAction(fromOffer(a)); }}>
              {a.label}
            </button>
          ))}
        </div>
      )}
      {record.figures && <AdminFigures items={record.figures} />}
      <section className="ws-panel p-5">
        <h2 className="sr-only">Details</h2>
        <dl className="grid gap-x-8 gap-y-4 sm:grid-cols-2 xl:grid-cols-3">
          {facts.map((f, i) => (
            <div key={`${f.label}-${i}`} className="min-w-0">
              <dt className="text-sm text-slate-600">{f.label}</dt>
              <dd className="mt-0.5 text-sm font-medium text-slate-900 [overflow-wrap:anywhere]"><FactValue fact={f} /></dd>
            </div>
          ))}
        </dl>
        {texts.map((f) => (
          <div key={f.label} className="mt-5 max-w-[75ch] text-sm">
            <h3 className="text-slate-600">{f.label}</h3>
            <p className="mt-0.5 text-slate-900 [overflow-wrap:anywhere]"><FactValue fact={f} /></p>
          </div>
        ))}
      </section>
      {record.lists.map((list) => (
        <section key={list.title} className="ws-panel overflow-hidden">
          <div className="flex items-start justify-between gap-4 px-5 py-4">
            <div>
              <h2 className="font-semibold">{list.title}</h2>
              {list.text && <p className="mt-0.5 max-w-[75ch] text-sm text-slate-600">{list.text}</p>}
            </div>
            {list.href && <Link href={list.href} className="shrink-0 text-sm font-semibold text-blue-700 underline underline-offset-4">Show all</Link>}
          </div>
          {list.rows.length > 0 ? (
            <div className="border-t border-slate-200"><Rows label={list.title} columns={list.columns} rows={list.rows} /></div>
          ) : (
            <p className="px-5 pb-5 text-sm text-slate-600">Nothing here yet.</p>
          )}
        </section>
      ))}
      {record.notes && (
        <section className="ws-panel p-5">
          <h2 className="font-semibold">Private notes</h2>
          <p className="mt-0.5 text-sm text-slate-600">Only people who run the site see these. A note cannot be changed later.</p>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const res = await callAdmin("action", { name: "note.add", target: id, values: { area, body: note } });
              if (!res.ok) return setNoteError(res.error);
              setNote("");
              setNoteError(null);
              void load();
            }}
            className="mt-4 space-y-3"
          >
            {noteError && <Notice tone="bad">{noteError}</Notice>}
            <label className="block text-sm font-semibold text-slate-800">
              New note
              <textarea required rows={2} maxLength={2000} value={note} onChange={(e) => setNote(e.target.value)} className="ws-field mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-normal" />
            </label>
            <button type="submit" className={btn.secondary}>Save note</button>
          </form>
          <ul className="mt-5 divide-y divide-slate-200">
            {record.notes.map((n) => (
              <li key={n.id} className="py-3 text-sm">
                <p className="whitespace-pre-wrap [overflow-wrap:anywhere]">{n.body}</p>
                <p className="mt-1 text-slate-600">{n.by}, {when(n.at)}</p>
              </li>
            ))}
          </ul>
        </section>
      )}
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
