"use client";

import React, { useEffect, useRef, useState } from "react";
import { btn, field } from "@/components/organizer/ui";
import { Notice } from "@/components/portal/ui";
import type { ActionField, OfferedAction } from "@/lib/admin/table";
import { EnterCode } from "./SecondStep";
import { callAdmin, type AdminAnswer } from "./useAdmin";

export interface RiskyAction {
  title: string;
  /** Exactly what will happen. */
  text: string;
  button: string;
  path: string;
  body: Record<string, unknown>;
  done: string;
  /** What the person fills in. It goes along as `values`. */
  fields?: ActionField[];
  /** Used instead of a plain call, such as for a download. */
  run?: () => Promise<AdminAnswer<{ message?: string }>>;
}

export const fromOffer = (offer: OfferedAction): RiskyAction => ({
  title: offer.title,
  text: offer.text,
  button: offer.button,
  done: offer.done,
  path: "action",
  body: { name: offer.name, target: offer.target, values: offer.values || {} },
  fields: offer.fields,
});

/** Says what will happen before a risky change, and asks for a new code when the last one is old. */
export const ConfirmDialog: React.FC<{ action: RiskyAction; onClose: () => void; onDone: (message: string) => void }> = ({
  action,
  onClose,
  onDone,
}) => {
  const ref = useRef<HTMLDialogElement>(null);
  const [needsCode, setNeedsCode] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  const [values, setValues] = useState<Record<string, string>>(() =>
    Object.fromEntries((action.fields || []).map((f) => [f.name, f.value || (f.kind === "choice" ? f.options?.[0]?.value || "" : "")]))
  );

  useEffect(() => {
    ref.current?.showModal?.();
  }, []);

  const run = async () => {
    setIsBusy(true);
    setError(null);
    const body = action.fields ? { ...action.body, values: { ...(action.body.values as object), ...values } } : action.body;
    const res = await (action.run ? action.run() : callAdmin<{ message?: string }>(action.path, body));
    setIsBusy(false);
    if (res.ok) return onDone(res.message || action.done);
    setNeedsCode(res.code === "confirm");
    if (res.code !== "confirm") setError(res.error);
  };

  return (
    <dialog
      ref={ref}
      onClose={onClose}
      aria-labelledby="confirm-title"
      className="m-auto w-[min(28rem,calc(100vw-2rem))] rounded-2xl bg-white p-6 text-slate-900 backdrop:bg-slate-900/50"
    >
      <h2 id="confirm-title" className="text-lg font-semibold [overflow-wrap:anywhere]">{action.title}</h2>
      <p className="mt-2 text-sm text-slate-700">{action.text}</p>
      <div className="mt-5 space-y-4">
        {error && <Notice tone="bad">{error}</Notice>}
        {needsCode ? (
          <EnterCode
            submitLabel={action.button}
            onDone={() => {
              setNeedsCode(false);
              void run();
            }}
          />
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void run();
            }}
            className="space-y-4"
          >
            {(action.fields || []).map((f) => {
              const props = {
                value: values[f.name],
                required: !f.isOptional,
                onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
                  setValues((v) => ({ ...v, [f.name]: e.target.value })),
                className: `${field} mt-1.5`,
              };
              return (
                <label key={f.name} className="block text-sm font-semibold text-slate-800">
                  {f.label}
                  {f.kind === "choice" ? (
                    <select {...props}>
                      {f.options?.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                    </select>
                  ) : (
                    <input type="text" inputMode={f.kind === "money" ? "decimal" : undefined} maxLength={300} {...props} />
                  )}
                </label>
              );
            })}
            <button type="submit" disabled={isBusy} className={btn.primary}>
              {isBusy ? "Saving" : action.button}
            </button>
          </form>
        )}
        <button type="button" onClick={() => ref.current?.close()} className={btn.quiet}>Cancel</button>
      </div>
    </dialog>
  );
};
