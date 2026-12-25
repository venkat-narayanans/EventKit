"use client";

import React, { useRef, useState } from "react";
import { FileUp, Loader2 } from "lucide-react";
import { Notice } from "@/components/portal/ui";
import { fetchOrganizerWorkspaceFromServer, useStore } from "@/lib/store";
import type { StatementLine, StatementReport } from "@/lib/statementMatch";
import { formatRupees } from "@/lib/teamFee";
import type { PayeeUpi } from "@/types";
import { btn, field } from "./ui";

type Problem = StatementReport["problems"][number];

const EXPLAIN: Record<Problem["kind"], (p: Problem) => string> = {
  not_found: (p) => `No payment with number ${p.reference}. The squad is asked to check it.`,
  amount: (p) => `Paid ${formatRupees(p.paidPaise || 0)}, and the fee is ${formatRupees(p.duePaise)}. Settle it with the squad, then confirm it yourself.`,
  taken: (p) => `Sent number ${p.reference}, which is another squad's payment.`,
  too_old: (p) => `Number ${p.reference} is from before the squad registered.`,
  returned: () => "The money went back to the squad. It has to pay again.",
  unclear: () => "In the statement, but not clear enough to confirm. Look at it yourself.",
  no_place: (p) => `Paid ${formatRupees(p.paidPaise || p.duePaise)}, but this squad cancelled or has no place. Send the money back.`,
  paid_twice: (p) => `Paid a second time, number ${p.reference}. You may want to send ${formatRupees(p.paidPaise || p.duePaise)} back.`,
};

async function post(body: Record<string, unknown>) {
  let data;
  try {
    const res = await fetch("/api/payments/account", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    data = await res.json();
  } catch {
    throw new Error("Feztra cannot be reached. Check your internet and try again.");
  }
  if (!data?.ok) throw new Error(data?.error || "The statement was not checked. Please try again.");
  return data;
}

const showDay = (iso?: string) =>
  iso ? new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" }) : "";

/** Confirms every squad whose payment is in the organiser's statement. */
export const StatementCheck: React.FC<{ upiIds: PayeeUpi[]; activeUpi?: string }> = ({ upiIds, activeUpi }) => {
  const events = useStore((s) => s.events);
  const input = useRef<HTMLInputElement>(null);
  const [upiId, setUpiId] = useState(activeUpi || "");
  const [locked, setLocked] = useState<File | null>(null);
  const [password, setPassword] = useState("");
  const [isBusy, setIsBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [done, setDone] = useState<{ report: StatementReport; showsReferences: boolean; from?: string; to?: string } | null>(null);

  const check = async (file: File, filePassword = "") => {
    setIsBusy(true);
    setProblem(null);
    setDone(null);
    try {
      const [{ readStatementFile, StatementFileError }, { readStatement }] = await Promise.all([
        import("@/lib/statement/file"),
        import("@/lib/statement/parse"),
      ]);
      try {
        const lines = await readStatementFile(file, filePassword);
        const { references } = await post({ action: "waitingReferences" });
        const result = readStatement(lines, references);
        if (result.transactions === 0) {
          throw new Error("Feztra found no payments in this file. A photo or scan cannot be read. Download the statement from your bank or UPI app as PDF, Excel or CSV.");
        }
        const { report } = await post({
          action: "statement",
          entries: result.entries,
          searched: result.showsReferences ? references : [],
          from: result.from,
          to: result.to,
          upiId: upiId || activeUpi,
        });
        setDone({ report, showsReferences: result.showsReferences, from: result.from, to: result.to });
        setLocked(null);
        setPassword("");
        void fetchOrganizerWorkspaceFromServer(useStore.getState().currentUser?.id);
      } catch (error) {
        if (error instanceof StatementFileError && error.needsPassword) {
          setLocked(file);
          if (!filePassword) return;
        }
        throw error;
      }
    } catch (error) {
      setProblem(error instanceof Error ? error.message : "The statement was not checked. Please try again.");
    } finally {
      setIsBusy(false);
    }
  };

  const squad = (line: StatementLine) => (
    <span className="font-semibold text-slate-900">
      {line.teamName}
      <span className="font-normal text-slate-600">, {events.find((e) => e.id === line.eventId)?.title || "event"}</span>
    </span>
  );
  const report = done?.report;

  return (
    <div className="max-w-md space-y-4">
      <p className="text-sm text-slate-600">
        Download the statement from your bank or UPI app and open it here. Feztra confirms every squad whose number, amount and date match. The file stays on this device, and only your squads&apos; payments are sent to Feztra.
      </p>
      {upiIds.length > 1 && (
        <label className="block text-sm font-semibold text-slate-800">
          Which UPI ID is this statement for?
          <select value={upiId} onChange={(e) => setUpiId(e.target.value)} className={`${field} mt-1.5`}>
            {upiIds.map((u) => (
              <option key={u.upiId} value={u.upiId}>{u.upiId}</option>
            ))}
          </select>
        </label>
      )}
      <input
        ref={input}
        type="file"
        accept=".pdf,.xlsx,.xls,.csv,.txt,.tsv,.html,application/pdf,text/csv"
        className="sr-only"
        aria-label="Statement file"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          setLocked(null);
          setPassword("");
          if (file) void check(file);
        }}
      />
      <button type="button" disabled={isBusy} onClick={() => input.current?.click()} className={btn.brand}>
        {isBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileUp className="h-4 w-4" />}
        {isBusy ? "Checking the statement" : done ? "Open another statement" : "Open a statement"}
      </button>
      {locked && (
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            void check(locked, password);
          }}
        >
          <label className="block text-sm font-semibold text-slate-800">
            Password of {locked.name}
            <input type="password" required autoComplete="off" value={password} onChange={(e) => setPassword(e.target.value)} className={`${field} mt-1.5`} />
          </label>
          <p className="text-sm text-slate-600">Your bank&apos;s email explains it. It is used on this device only.</p>
          <button type="submit" disabled={isBusy} className={btn.primary}>Open it</button>
        </form>
      )}
      {problem && <Notice tone="bad">{problem}</Notice>}
      {report && (
        <div role="status" className="space-y-4">
          <Notice tone={report.confirmed.length ? "good" : undefined}>
            {report.confirmed.length === 0
              ? "No new payments to confirm"
              : report.confirmed.length === 1
              ? "1 squad confirmed"
              : `${report.confirmed.length} squads confirmed`}
            {done?.from && `, from ${showDay(done.from)} to ${showDay(done.to)}`}.
          </Notice>
          {report.confirmed.length > 0 && (
            <ul className="space-y-1 text-sm">
              {report.confirmed.map((c) => (
                <li key={c.teamId}>{squad(c)}</li>
              ))}
            </ul>
          )}
          {report.problems.length > 0 && (
            <div>
              <h3 className="text-sm font-semibold">Needs a look</h3>
              <ul className="mt-2 divide-y divide-slate-200 rounded-xl border border-slate-200">
                {report.problems.map((p, i) => (
                  <li key={`${p.teamId}-${i}`} className="px-4 py-3 text-sm">
                    {squad(p)}
                    <p className="text-slate-700">{EXPLAIN[p.kind](p)}</p>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {report.notCovered > 0 && !done?.showsReferences && (
            <p className="text-sm text-slate-600">
              This statement leaves out the 12-digit UPI numbers of some payments, so Feztra cannot say who is missing. Try the statement of your UPI app.
            </p>
          )}
          {report.notCovered > 0 && done?.showsReferences && (
            <p className="text-sm text-slate-600">
              {report.notCovered === 1 ? "1 squad is" : `${report.notCovered} squads are`} still waiting. Their payments are newer than this statement, or went to another UPI ID. Open a newer one later.
            </p>
          )}
        </div>
      )}
    </div>
  );
};
