"use client";

import { useCallback, useEffect, useState } from "react";
import type { PayoutSummary } from "@/lib/teamPayments";

const UNREACHABLE = "Festra cannot be reached. Check your internet and try again.";

/** The college's payment connection. Kept out of the saved workspace on purpose. */
export function usePayouts(enabled = true) {
  const [summary, setSummary] = useState<PayoutSummary | null>(null);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(async () => {
    try {
      const res = await fetch("/api/payments/account", { cache: "no-store" });
      const data = await res.json();
      if (!res.ok || !data?.ok) throw new Error(data?.error || UNREACHABLE);
      setSummary(data.summary);
      setError(null);
    } catch (err) {
      setError(err instanceof Error && err.name === "Error" ? err.message : UNREACHABLE);
    }
  }, []);

  useEffect(() => {
    if (enabled) void reload();
  }, [enabled, reload]);

  /** Resolves to an error message, or null once it is saved. */
  const send = async (body: Record<string, unknown>): Promise<string | null> => {
    try {
      const res = await fetch("/api/payments/account", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await res.json();
      if (!res.ok || !data?.ok) return data?.error || "Nothing was saved. Please try again.";
      setSummary(data.summary);
      return null;
    } catch {
      return UNREACHABLE;
    }
  };

  return { summary, error, reload, send };
}
