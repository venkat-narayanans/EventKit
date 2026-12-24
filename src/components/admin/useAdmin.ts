"use client";

import { useCallback, useEffect, useState } from "react";

export interface AdminState {
  step: "google" | "enrol" | "code" | "open";
  email?: string;
  role?: "platform_admin" | "support";
  isFresh?: boolean;
  recoveryCodesLeft?: number;
}

export type AdminAnswer<T> = ({ ok: true } & T) | { ok: false; code?: string; error: string };

export async function callAdmin<T = object>(path: string, body?: unknown, method?: string): Promise<AdminAnswer<T>> {
  try {
    const res = await fetch(`/api/admin/${path}`, {
      method: method || (body === undefined ? "GET" : "POST"),
      cache: "no-store",
      ...(body === undefined ? {} : { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
    });
    const data = await res.json();
    if (res.ok && data?.ok) return data;
    return { ok: false, code: data?.code, error: data?.error || "That did not work. Please try again." };
  } catch {
    return { ok: false, error: "The server cannot be reached. Check your internet and try again." };
  }
}

/** Asks for a table as a file and hands it to the browser. */
export async function downloadCsv(name: string, query: string): Promise<AdminAnswer<{ message?: string }>> {
  try {
    const res = await fetch("/api/admin/export", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, query }),
    });
    if (!res.ok) {
      const data = await res.json().catch(() => null);
      return { ok: false, code: data?.code, error: data?.error || "The export did not work. Please try again." };
    }
    const url = URL.createObjectURL(await res.blob());
    const link = document.createElement("a");
    link.href = url;
    link.download = /filename="([^"]+)"/.exec(res.headers.get("Content-Disposition") || "")?.[1] || `${name}.csv`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
    return { ok: true };
  } catch {
    return { ok: false, error: "The server cannot be reached. Check your internet and try again." };
  }
}

export function useAdminState() {
  const [state, setState] = useState<AdminState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const reload = useCallback(async () => {
    const res = await callAdmin<AdminState>("session");
    if (res.ok) {
      setState(res);
      setError(null);
    } else setError(res.error);
  }, []);
  useEffect(() => {
    void reload();
  }, [reload]);
  return { state, error, reload };
}
