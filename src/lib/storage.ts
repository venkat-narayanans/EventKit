import type { StateStorage } from "zustand/middleware";
import type { CertificateConfig, GeneratedCertificate } from "@/types";

const DB_NAME = "festra-local-db";
const STORE_NAME = "workspace";
const DB_VERSION = 1;

function openFestraDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("IndexedDB is unavailable"));
      return;
    }
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error("IndexedDB open error"));
  });
}

async function idbGet(key: string): Promise<string | null> {
  const db = await openFestraDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readonly");
    const store = tx.objectStore(STORE_NAME);
    const req = store.get(key);
    req.onsuccess = () => resolve((req.result as string | undefined) ?? null);
    req.onerror = () => reject(req.error);
  });
}

async function idbSet(key: string, value: string): Promise<void> {
  const db = await openFestraDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readwrite");
    const store = tx.objectStore(STORE_NAME);
    const req = store.put(value, key);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}

async function idbRemove(key: string): Promise<void> {
  const db = await openFestraDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readwrite");
    const store = tx.objectStore(STORE_NAME);
    const req = store.delete(key);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}

/**
 * Zustand-compatible async storage adapter backed by IndexedDB.
 * Seamlessly migrates any legacy data from localStorage on first read,
 * lifting the 5 MB localStorage ceiling so full certificate batches persist locally.
 */
export const indexedDBStorage: StateStorage = {
  getItem: async (name: string): Promise<string | null> => {
    if (typeof window === "undefined") return null;

    if (typeof indexedDB !== "undefined") {
      try {
        const existing = await idbGet(name);
        if (existing !== null) return existing;

        // Migrate legacy localStorage payload if present
        const legacy = window.localStorage?.getItem(name) ?? null;
        if (legacy !== null) {
          await idbSet(name, legacy);
          window.localStorage.removeItem(name);
          return legacy;
        }
        return null;
      } catch {
        // Fallback safely to localStorage if IndexedDB is blocked (e.g. private browsing restrictions)
      }
    }

    try {
      return window.localStorage?.getItem(name) ?? null;
    } catch {
      return null;
    }
  },

  setItem: async (name: string, value: string): Promise<void> => {
    if (typeof window === "undefined") return;

    if (typeof indexedDB !== "undefined") {
      try {
        await idbSet(name, value);
        return;
      } catch {
        // Fallback below
      }
    }

    try {
      window.localStorage?.setItem(name, value);
    } catch {
      // Ignore quota exceeded in restricted environments
    }
  },

  removeItem: async (name: string): Promise<void> => {
    if (typeof window === "undefined") return;

    if (typeof indexedDB !== "undefined") {
      try {
        await idbRemove(name);
      } catch {
        // Fallback below
      }
    }

    try {
      window.localStorage?.removeItem(name);
    } catch {
      // Ignore
    }
  },
};

export interface StorageEstimateInfo {
  usageBytes: number;
  quotaBytes: number;
  percentUsed: number;
}

export async function getDeviceStorageEstimate(): Promise<StorageEstimateInfo | null> {
  if (typeof navigator === "undefined" || !navigator.storage?.estimate) {
    return null;
  }
  try {
    const est = await navigator.storage.estimate();
    const usage = est.usage ?? 0;
    const quota = est.quota ?? 0;
    return {
      usageBytes: usage,
      quotaBytes: quota,
      percentUsed: quota > 0 ? Number(((usage / quota) * 100).toFixed(2)) : 0,
    };
  } catch {
    return null;
  }
}

export interface CompactCertificateRecord
  extends Omit<GeneratedCertificate, "templateSnapshot"> {
  templateVersionId: string;
}

/**
 * Deduplicates shared CertificateConfig snapshots (backgrounds, logos, signatures)
 * out of individual certificate records before persisting to IndexedDB.
 * Cuts storage footprint of 500 issued certificates by ~99%.
 */
export function normalizeCertificatesForStorage(
  certs: GeneratedCertificate[]
): {
  compactCertificates: CompactCertificateRecord[];
  templates: Record<string, CertificateConfig>;
} {
  const templates: Record<string, CertificateConfig> = {};
  const fingerprintToId = new Map<string, string>();
  const compactCertificates: CompactCertificateRecord[] = [];

  for (const cert of certs) {
    const tpl = cert.templateSnapshot;
    const key = cert.templateVersionId || `${cert.eventId}:${cert.batchType}:${tpl.backgroundDataUrl?.length || 0}:${tpl.elements?.length || 0}:${tpl.borderStyle || ""}`;

    let versionId = fingerprintToId.get(key);
    if (!versionId) {
      versionId = key;
      fingerprintToId.set(key, versionId);
      templates[versionId] = tpl;
    }

    const { templateSnapshot: _omitted, ...rest } = cert;
    compactCertificates.push({
      ...rest,
      templateVersionId: versionId,
    });
  }

  return { compactCertificates, templates };
}

/**
 * Re-links normalized certificate records with their shared CertificateConfig template in memory.
 */
export function hydrateCertificatesFromStorage(
  records: Array<CompactCertificateRecord | GeneratedCertificate> | undefined,
  templates: Record<string, CertificateConfig> | undefined,
  fallbackConfig: CertificateConfig
): GeneratedCertificate[] {
  if (!Array.isArray(records)) return [];
  return records.map((rec) => {
    const existingSnapshot = (rec as GeneratedCertificate).templateSnapshot;
    const matched =
      (rec.templateVersionId && templates?.[rec.templateVersionId]) ||
      existingSnapshot ||
      fallbackConfig;
    return {
      ...rec,
      templateSnapshot: matched,
    };
  });
}
