import React from "react";

/** The Festra mark: an admit pass with its two punched notches. */
export const FestraMark: React.FC<{ className?: string }> = ({ className = "h-8 w-8" }) => (
  <svg viewBox="0 0 32 32" className={className} aria-hidden="true">
    <path
      d="M7 2h18a3 3 0 0 1 3 3v12.5a3.5 3.5 0 0 0 0 7V27a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3v-2.5a3.5 3.5 0 0 0 0-7V5a3 3 0 0 1 3-3Z"
      fill="#132126"
    />
    <path d="M11 7h11v3.6h-7v2.7h5.800v3.5H15V24h-4Z" fill="#ffb81f" />
  </svg>
);

export const FestraWordmark: React.FC<{ className?: string }> = ({ className = "" }) => (
  <span className={`inline-flex items-center gap-2 ${className}`}>
    <FestraMark className="h-8 w-8 shrink-0" />
    <span className="text-[1.375rem] font-bold leading-none tracking-tight [font-stretch:120%]">Festra</span>
  </span>
);
