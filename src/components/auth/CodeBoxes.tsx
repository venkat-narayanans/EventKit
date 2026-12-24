"use client";

import React, { useState } from "react";

interface CodeBoxesProps {
  id: string;
  label: string;
  value: string;
  onChange: (digits: string) => void;
  /** Called once all six digits are there, so nobody has to press a button. */
  onFull?: (digits: string) => void;
  /** Phones offer codes from messages and email. An authenticator app has no such offer. */
  fromMessage?: boolean;
  errorId?: string;
  disabled?: boolean;
}

/**
 * Six boxes drawn over one real input. With a single input, paste, autofill, backspace and
 * screen readers all work the way people know.
 */
export const CodeBoxes: React.FC<CodeBoxesProps> = ({
  id,
  label,
  value,
  onChange,
  onFull,
  fromMessage = false,
  errorId,
  disabled,
}) => {
  const [isFocused, setIsFocused] = useState(false);
  return (
    <div>
      <label htmlFor={id} className="block text-sm font-semibold text-slate-800">
        {label}
      </label>
      <div className="relative mt-2 max-w-xs">
        <div aria-hidden="true" className="grid grid-cols-6 gap-2">
          {Array.from({ length: 6 }, (_, i) => (
            <span
              key={i}
              className={`flex h-14 items-center justify-center rounded-xl border bg-white text-2xl font-semibold tabular-nums text-slate-900 ${
                errorId
                  ? "border-rose-600"
                  : isFocused && i === Math.min(value.length, 5)
                  ? "border-blue-600 ring-2 ring-blue-600"
                  : "border-slate-400"
              }`}
            >
              {value[i] || ""}
            </span>
          ))}
        </div>
        <input
          id={id}
          type="text"
          inputMode="numeric"
          autoComplete={fromMessage ? "one-time-code" : "off"}
          autoFocus
          required
          pattern="[0-9]{6}"
          title="6 digits"
          readOnly={disabled}
          aria-invalid={Boolean(errorId)}
          aria-describedby={errorId}
          value={value}
          onFocus={() => setIsFocused(true)}
          onBlur={() => setIsFocused(false)}
          onChange={(e) => {
            const digits = e.target.value.replace(/\D/g, "").slice(0, 6);
            onChange(digits);
            if (digits.length === 6 && digits !== value) onFull?.(digits);
          }}
          // Invisible, but still there to tap, paste into and read out. 16px stops zooming on iPhones.
          className="absolute inset-0 h-full w-full cursor-text text-base opacity-0"
        />
      </div>
    </div>
  );
};
