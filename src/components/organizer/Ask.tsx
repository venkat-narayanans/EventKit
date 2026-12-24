"use client";

import React, { useState } from "react";
import { Notice } from "@/components/portal/ui";
import { Sheet } from "@/components/portal/Sheet";
import { btn, field } from "./ui";

interface AskProps {
  title: string;
  /** Says exactly what will happen. */
  text: React.ReactNode;
  button: string;
  /** When set, the person must also write this down. */
  reason?: string;
  run: (reason: string) => Promise<{ ok: boolean; error?: string }>;
  onClose: () => void;
}

/** Asks before a step that is hard to take back. */
export const Ask: React.FC<AskProps> = ({ title, text, button, reason, run, onClose }) => {
  const [value, setValue] = useState("");
  const [problem, setProblem] = useState("");
  const [isBusy, setIsBusy] = useState(false);
  return (
    <Sheet title={title} onClose={onClose}>
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          setIsBusy(true);
          setProblem("");
          void run(value.trim()).then((answer) => {
            setIsBusy(false);
            if (answer.ok) onClose();
            else setProblem(answer.error || "This did not work. Please try again.");
          });
        }}
      >
        <p className="text-base text-slate-700">{text}</p>
        {reason && (
          <label className="block text-sm font-semibold text-slate-800">
            {reason}
            <input required maxLength={300} value={value} onChange={(e) => setValue(e.target.value)} className={`${field} mt-1.5`} />
          </label>
        )}
        {problem && <Notice tone="bad">{problem}</Notice>}
        <div className="flex flex-wrap gap-2">
          <button type="submit" disabled={isBusy} className={btn.primary}>{isBusy ? "One moment" : button}</button>
          <button type="button" onClick={onClose} className={btn.secondary}>Keep it as it is</button>
        </div>
      </form>
    </Sheet>
  );
};
