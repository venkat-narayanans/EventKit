"use client";

import React, { useEffect, useRef, useState } from "react";
import { btn } from "@/components/organizer/ui";
import { Notice } from "@/components/portal/ui";
import { EnterCode } from "./SecondStep";
import { callAdmin } from "./useAdmin";

export interface RiskyAction {
  title: string;
  /** Exactly what will happen. */
  text: string;
  button: string;
  path: string;
  body: Record<string, unknown>;
  done: string;
}

/** Says what will happen before a risky change, and asks for a new code when the last one is old. */
export const ConfirmDialog: React.FC<{ action: RiskyAction; onClose: () => void; onDone: () => void }> = ({
  action,
  onClose,
  onDone,
}) => {
  const ref = useRef<HTMLDialogElement>(null);
  const [needsCode, setNeedsCode] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);

  useEffect(() => {
    ref.current?.showModal?.();
  }, []);

  const run = async () => {
    setIsBusy(true);
    setError(null);
    const res = await callAdmin(action.path, action.body);
    setIsBusy(false);
    if (res.ok) return onDone();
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
          <button type="button" disabled={isBusy} onClick={() => void run()} className={btn.primary}>
            {isBusy ? "Saving" : action.button}
          </button>
        )}
        <button type="button" onClick={() => ref.current?.close()} className={btn.quiet}>Cancel</button>
      </div>
    </dialog>
  );
};
