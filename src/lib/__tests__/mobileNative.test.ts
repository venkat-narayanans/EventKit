import { describe, it, expect } from "vitest";
import {
  getNativePlatform,
  isNativeMobileApp,
  saveOrShareGeneratedFile,
  triggerScanHaptic,
} from "../mobileNative";
import { decodeQrFromImageDataUrl } from "../qrScanner";

describe("Capacitor Mobile Native Bridge", () => {
  it("detects web environment safely during unit tests and SSR", () => {
    expect(isNativeMobileApp()).toBe(false);
    expect(getNativePlatform()).toBe("web");
  });

  it("no-ops native haptics gracefully in web mode", async () => {
    await expect(triggerScanHaptic("success")).resolves.toBeUndefined();
    await expect(triggerScanHaptic("warning")).resolves.toBeUndefined();
    await expect(triggerScanHaptic("error")).resolves.toBeUndefined();
  });

  it("triggers standard browser download fallback when saveOrShareGeneratedFile runs on web", async () => {
    const originalCreateObjectUrl = URL.createObjectURL;
    const originalRevokeObjectUrl = URL.revokeObjectURL;
    URL.createObjectURL = () => "blob:mock-cert";
    URL.revokeObjectURL = () => {};

    let clickedDownload = "";
    const origCreateElement = document.createElement.bind(document);
    document.createElement = ((tag: string) => {
      const el = origCreateElement(tag);
      if (tag.toLowerCase() === "a") {
        (el as HTMLAnchorElement).click = () => {
          clickedDownload = (el as HTMLAnchorElement).download;
        };
      }
      return el;
    }) as typeof document.createElement;

    try {
      await saveOrShareGeneratedFile({
        filename: "FST-MOBILE-001.svg",
        textContent: "<svg></svg>",
        mimeType: "image/svg+xml",
      });
      expect(clickedDownload).toBe("FST-MOBILE-001.svg");
    } finally {
      document.createElement = origCreateElement;
      URL.createObjectURL = originalCreateObjectUrl;
      URL.revokeObjectURL = originalRevokeObjectUrl;
    }
  });

  it("returns null gracefully when decodeQrFromImageDataUrl receives empty input", async () => {
    expect(await decodeQrFromImageDataUrl("")).toBeNull();
  });
});
