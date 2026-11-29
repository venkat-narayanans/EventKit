import { describe, it, expect, beforeEach } from "vitest";
import {
  normalizeCertificatesForStorage,
  hydrateCertificatesFromStorage,
  indexedDBStorage,
} from "../storage";
import { calculateScaledDimensions } from "../media";
import { CERTIFICATE_TEMPLATES, generateBulkCertificates } from "../certificate";
import type { CertificateRecipient } from "@/types";

describe("Local-First Storage & Compression Engine", () => {
  const sampleTemplate = {
    ...CERTIFICATE_TEMPLATES[0].config,
    eventId: "hack-ai-2026",
    backgroundDataUrl: "data:image/webp;base64," + "A".repeat(20_000),
  };

  it("deduplicates shared templates across 200 generated certificates and rehydrates losslessly", () => {
    const recipients: CertificateRecipient[] = Array.from({ length: 200 }, (_, i) => ({
      id: `rec-${i}`,
      name: `Student ${i}`,
      email: `student${i}@college.edu`,
      teamName: `Squad ${Math.floor(i / 4)}`,
      collegeName: "NIT Trichy",
      awardRole: "Participant",
      certificateCode: `FEST-2026-${i}`,
      verificationHash: `HASH-${i}`,
      issueDate: "2026-11-29",
      source: "registration",
    }));

    const bulk = generateBulkCertificates(
      sampleTemplate,
      recipients,
      "HackCampus 2026",
      "participation"
    );

    const rawBytes = JSON.stringify(bulk).length;
    const { compactCertificates, templates } = normalizeCertificatesForStorage(bulk);
    const normalizedBytes = JSON.stringify({ compactCertificates, templates }).length;

    expect(compactCertificates).toHaveLength(200);
    expect(Object.keys(templates)).toHaveLength(1);
    expect(normalizedBytes).toBeLessThan(rawBytes * 0.15);

    const rehydrated = hydrateCertificatesFromStorage(
      compactCertificates,
      templates,
      sampleTemplate
    );
    expect(rehydrated).toHaveLength(200);
    expect(rehydrated[199].templateSnapshot.backgroundDataUrl).toBe(
      sampleTemplate.backgroundDataUrl
    );
    expect(rehydrated[199].recipient.name).toBe("Student 199");
  });

  it("preserves aspect ratio without upscaling small images", () => {
    expect(calculateScaledDimensions(4000, 2000, 1600, 1133)).toEqual({
      width: 1600,
      height: 800,
    });
    expect(calculateScaledDimensions(800, 600, 1600, 1133)).toEqual({
      width: 800,
      height: 600,
    });
    expect(calculateScaledDimensions(1000, 2000, 1600, 1133)).toEqual({
      width: 567,
      height: 1133,
    });
  });

  describe("indexedDBStorage fallback adapter", () => {
    beforeEach(() => {
      const mem = new Map<string, string>();
      Object.defineProperty(globalThis, "window", {
        value: {
          localStorage: {
            getItem: (k: string) => mem.get(k) ?? null,
            setItem: (k: string, v: string) => {
              mem.set(k, v);
            },
            removeItem: (k: string) => {
              mem.delete(k);
            },
            clear: () => mem.clear(),
          },
        },
        configurable: true,
      });
    });

    it("falls back cleanly to localStorage when IndexedDB is unavailable", async () => {
      await indexedDBStorage.setItem("test-key", JSON.stringify({ hello: "world" }));
      const loaded = await indexedDBStorage.getItem("test-key");
      expect(loaded).toBe('{"hello":"world"}');

      await indexedDBStorage.removeItem("test-key");
      expect(await indexedDBStorage.getItem("test-key")).toBeNull();
    });
  });
});
