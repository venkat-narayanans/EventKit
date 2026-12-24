"use client";

import React, { useState } from "react";
import { Notice } from "@/components/portal/ui";
import { askServer, useStore } from "@/lib/store";
import type { Coupon, Event } from "@/types";
import { btn, field } from "./ui";

const EMPTY = { code: "", kind: "percent" as Coupon["kind"], value: "10", maxUses: "20", expiresAt: "" };
const label = "block text-sm font-semibold text-slate-800";

export const CouponsPanel: React.FC<{ event: Event }> = ({ event }) => {
  const { coupons, teams } = useStore();
  const [form, setForm] = useState(EMPTY);
  const [problem, setProblem] = useState("");
  const [isBusy, setIsBusy] = useState(false);
  const own = coupons.filter((c) => c.eventId === event.id);

  const save = async (coupon: Record<string, unknown>) => {
    setIsBusy(true);
    const answer = await askServer({ action: "saveCoupon", coupon: { eventId: event.id, ...coupon } });
    setIsBusy(false);
    setProblem(answer.ok ? "" : answer.error || "");
    return answer.ok;
  };

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_20rem]">
      {own.length === 0 ? (
        <p className="ws-panel p-6 text-sm text-slate-600">No coupons yet. A coupon takes something off the entry fee.</p>
      ) : (
        <ul className="ws-panel divide-y divide-slate-200 self-start overflow-hidden">
          {own.map((c) => {
            const used = teams.filter((t) => t.eventId === event.id && t.couponCode === c.code && !t.cancelledAt).length;
            return (
              <li key={c.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
                <div>
                  <p className="font-semibold">{c.code}</p>
                  <p className="text-sm text-slate-600">
                    {c.kind === "percent" ? `${c.value}% off` : `₹${c.value} off`}, used {used} of {c.maxUses}
                    {c.expiresAt && `, until ${new Date(c.expiresAt).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}`}
                    {!c.isActive && ", switched off"}
                  </p>
                </div>
                <button type="button" disabled={isBusy} onClick={() => void save({ ...c, isActive: !c.isActive })} className={btn.secondary}>
                  {c.isActive ? "Switch off" : "Switch on"}
                </button>
              </li>
            );
          })}
        </ul>
      )}
      <form
        className="ws-panel space-y-4 self-start p-5"
        onSubmit={(e) => {
          e.preventDefault();
          void save({ ...form, value: Number(form.value), maxUses: Number(form.maxUses), expiresAt: form.expiresAt || undefined, isActive: true }).then((ok) => ok && setForm(EMPTY));
        }}
      >
        <h2 className="text-base font-semibold">New coupon</h2>
        <label className={label}>
          Code
          <input required minLength={4} maxLength={24} value={form.code} placeholder="EARLYBIRD" onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase() })} className={`${field} mt-1.5`} />
        </label>
        <div className="grid grid-cols-2 gap-3">
          <label className={label}>
            Takes off
            <input required type="number" min={1} max={form.kind === "percent" ? 100 : 100000} value={form.value} onChange={(e) => setForm({ ...form, value: e.target.value })} className={`${field} mt-1.5`} />
          </label>
          <label className={label}>
            In
            <select value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value as Coupon["kind"] })} className={`${field} mt-1.5`}>
              <option value="percent">Percent</option>
              <option value="amount">Rupees</option>
            </select>
          </label>
        </div>
        <label className={label}>
          Squads that can use it
          <input required type="number" min={1} max={10000} value={form.maxUses} onChange={(e) => setForm({ ...form, maxUses: e.target.value })} className={`${field} mt-1.5`} />
        </label>
        <label className={label}>
          Ends (optional)
          <input type="datetime-local" value={form.expiresAt} onChange={(e) => setForm({ ...form, expiresAt: e.target.value })} className={`${field} mt-1.5`} />
        </label>
        {problem && <Notice tone="bad">{problem}</Notice>}
        <button type="submit" disabled={isBusy} className={btn.primary}>Add coupon</button>
      </form>
    </div>
  );
};
